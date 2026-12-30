import { readFileSync } from 'node:fs';
import { describe, expect } from 'vitest';
import type { AppendResult } from '../../../src/core/events/event-store.ts';
import { createEventStore } from '../../../src/core/events/event-store.ts';
import { testEventTypes } from '../../support/event-test-types.ts';
import { test, write } from '../../support/event-store-fixture.ts';
import type { EventStoreFixture } from '../../support/event-store-fixture.ts';

const eng = { kind: 'engagement' as const, id: 'eng-001' };
const marker = 'ZZ-SECRET-7f3a';
const noted = (note: string): { type: string; data: Record<string, unknown> } => ({
  type: 'test_noted',
  data: { note },
});

function seeded(fixture: EventStoreFixture): number {
  const result = fixture.store.append(write(eng, 0, 'k-inv-seed', [noted('semilla')]));
  if (result.status !== 'accepted') throw new Error('seed was not accepted');
  return result.version;
}

function invalid(result: AppendResult): { field: string; rule: string } {
  if (result.status !== 'rejected' || result.reason !== 'invalid') {
    throw new Error(`expected invalid, got ${JSON.stringify(result)}`);
  }
  return { field: result.field, rule: result.rule };
}

function unchangedBy(fixture: EventStoreFixture, run: () => AppendResult): AppendResult {
  const before = fixture.snapshot();
  const result = run();
  expect(fixture.snapshot()).toEqual(before);
  return result;
}

describe('an invalid write never touches stored records (US4, FR-016 to FR-020)', () => {
  test('an unregistered event type is named', ({ eventStore }) => {
    const version = seeded(eventStore);
    const result = unchangedBy(eventStore, () =>
      eventStore.store.append(write(eng, version, 'k-inv-1', [{ type: 'test_unknown', data: {} }])),
    );
    const problem = invalid(result);
    expect(problem.field).toBe('events[0].type');
    expect(problem.rule).toContain('test_unknown');
  });

  test('data with a missing, wrong or extra field', ({ eventStore }) => {
    const version = seeded(eventStore);
    const cases: [Record<string, unknown>, string, string][] = [
      [{}, 'events[0].data.note', 'missing'],
      [{ note: 5 }, 'events[0].data.note', 'wrong_kind'],
      [{ note: 'x', colour: 'rojo' }, 'events[0].data.colour', 'not_defined'],
    ];
    for (const [data, field, rule] of cases) {
      const result = unchangedBy(eventStore, () =>
        eventStore.store.append(write(eng, version, 'k-inv-2', [{ type: 'test_noted', data }])),
      );
      expect(invalid(result)).toEqual({ field, rule });
    }
  });

  test('edge cases of shape', ({ eventStore }) => {
    const version = seeded(eventStore);
    const run = (input: unknown): { field: string; rule: string } =>
      invalid(unchangedBy(eventStore, () => eventStore.store.append(input)));
    expect(run(write(eng, version, 'k-inv-3', [])).field).toBe('events');
    expect(run(write(eng, version, 'k-inv-3', Array.from({ length: 101 }, () => noted('x')))).field).toBe('events');
    expect(
      run(write({ kind: 'contact', id: 'con-001' }, 0, 'k-inv-3', [{ type: 'test_flagged', data: { flag: true } }])).rule,
    ).toContain('contact');
    expect(run({ ...write(eng, version, 'k-inv-3', [noted('x')]), sequence: 7 }).field).toBe('sequence');
    expect(
      run(write(eng, version, 'k-inv-3', [{ ...noted('x'), storedAt: '2026-01-01T00:00:00.000Z' } as ReturnType<typeof noted>])).field,
    ).toBe('events[0].storedAt');
    expect(run(write({ kind: 'deal' as 'engagement', id: 'x' }, 0, 'k-inv-3', [noted('x')])).field).toBe('subject.kind');
    expect(run(write({ kind: 'engagement', id: 'a b' }, 0, 'k-inv-3', [noted('x')])).field).toBe('subject.id');
    expect(run(write(eng, version, 'k-inv-3', [{ ...noted('x'), voids: 1 }])).field).toBe('events[0].voids');
    expect(run(write(eng, version, 'k-inv-3', [noted('x'.repeat(262_144))])).rule).toBe('too_large');
  });

  test('a write whose third event is invalid stores none and the sequence does not advance', ({ eventStore }) => {
    const version = seeded(eventStore);
    const result = unchangedBy(eventStore, () =>
      eventStore.store.append(
        write(eng, version, 'k-inv-4', [noted('a'), noted('b'), { type: 'test_noted', data: { note: 3 } }]),
      ),
    );
    expect(invalid(result).field).toBe('events[2].data.note');
    const next = eventStore.store.append(write(eng, version, 'k-inv-5', [noted('c')]));
    expect(next).toMatchObject({ status: 'accepted', version: eventStore.snapshot().maxSequence });
    expect(eventStore.snapshot().maxSequence).toBe(version + 1);
  });

  test('a storage fault on the third insert throws and stores none of the write', ({ eventStore }) => {
    const version = seeded(eventStore);
    const before = eventStore.snapshot();
    eventStore.db.exec(
      "CREATE TEMP TRIGGER fail_test BEFORE INSERT ON main.event WHEN NEW.event_type = 'test_failing' BEGIN SELECT RAISE(ABORT, 'test failure'); END;",
    );
    try {
      const input = write(eng, version, 'k-inv-6', [
        noted('a'),
        noted('b'),
        { type: 'test_failing', data: {} },
      ]);
      expect(() => eventStore.store.append(input)).toThrow('test failure');
      expect(eventStore.snapshot()).toEqual(before);
      expect(eventStore.logLines()).toEqual([]);
    } finally {
      eventStore.db.exec('DROP TRIGGER fail_test');
    }
    const next = eventStore.store.append(write(eng, version, 'k-inv-7', [noted('c')]));
    expect(next).toMatchObject({ status: 'accepted', version: before.maxSequence + 1 });
  });

  test('every rejection adds one line with the same keys and no data', ({ eventStore }) => {
    const version = seeded(eventStore);
    const first = eventStore.store.append(write(eng, version, 'k-inv-8', [noted(marker)]));
    if (first.status !== 'accepted') throw new Error('expected accepted');
    const rejections: [string, unknown][] = [
      ['invalid', write(eng, first.version, 'k-inv-9', [{ type: 'test_noted', data: { note: marker, colour: 'x' } }])],
      ['stale', write(eng, version, 'k-inv-10', [noted(marker)])],
      ['key_conflict', write(eng, first.version, 'k-inv-8', [noted(`${marker}!`)])],
    ];
    for (const [reason, input] of rejections) {
      const lines = eventStore.logLines().length;
      expect(eventStore.store.append(input)).toMatchObject({ status: 'rejected', reason });
      const after = eventStore.logLines();
      expect(after, reason).toHaveLength(lines + 1);
      const line = after[after.length - 1];
      expect(Object.keys(line ?? {}).sort()).toEqual(
        ['detail', 'eventTypes', 'idempotencyKey', 'reason', 'subject', 'time'],
      );
      expect(line).toMatchObject({
        reason,
        subject: eng,
        eventTypes: ['test_noted'],
        idempotencyKey: (input as { idempotencyKey: string }).idempotencyKey,
      });
    }
    expect(readFileSync(eventStore.logPath, 'utf8')).not.toContain(marker);
  });

  test('the log line is built from field names, never from values', ({ eventStore }) => {
    const version = seeded(eventStore);
    eventStore.store.append(
      write(eng, version, 'k-inv-11', [{ type: 'test_noted', data: { note: 'x', 'ZZ-NAME-1': marker } }]),
    );
    const [line] = eventStore.logLines();
    expect(line?.detail).toContain('ZZ-NAME-1');
    expect(readFileSync(eventStore.logPath, 'utf8')).not.toContain(marker);
  });

  test('a rejection that cannot be parsed is still logged, with no subject', ({ eventStore }) => {
    eventStore.store.append('not a write');
    expect(eventStore.logLines()).toEqual([
      expect.objectContaining({ reason: 'invalid', subject: null, eventTypes: [], idempotencyKey: null }),
    ]);
  });

  test('a log that cannot be written does not hide the rejection', ({ eventStore }) => {
    const store = createEventStore({
      db: eventStore.db,
      registry: testEventTypes,
      logRejection: () => {
        throw new Error('disk full');
      },
    });
    expect(store.append(write(eng, 9, 'k-inv-12', [noted('x')]))).toMatchObject({
      status: 'rejected',
      reason: 'stale',
    });
  });
});
