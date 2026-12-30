import { readFileSync } from 'node:fs';
import { describe, expect } from 'vitest';
import type { Domain } from '../../../src/core/events/domain.ts';
import { createEventStore } from '../../../src/core/events/event-store.ts';
import { jsonLinesLog } from '../../../src/core/events/rejection-log.ts';
import type { RejectionEntry } from '../../../src/core/events/rejection-log.ts';
import { shippedEventTypes } from '../../../src/core/events/shipped-event-types.ts';
import { settableClock } from '../../support/clock.ts';
import { testEventTypes } from '../../support/event-test-types.ts';
import { test, write } from '../../support/event-store-fixture.ts';

const eng = { kind: 'engagement' as const, id: 'eng-001' };
const noted = { type: 'test_noted', data: { note: 'a' } };

describe('one clock for the store (R1)', () => {
  test('events carry the clock time, and two appends a second apart differ by one second', ({ eventStore }) => {
    const clock = settableClock('2026-11-25T14:00:00.000Z');
    const store = createEventStore({
      db: eventStore.db,
      registry: [...shippedEventTypes, ...testEventTypes],
      logRejection: jsonLinesLog(eventStore.logPath),
      now: clock.now,
    });
    const first = store.append(write(eng, 0, 'k-clock-1', [noted]));
    clock.advance(1000);
    const second = store.append(write(eng, 1, 'k-clock-2', [noted]));
    if (first.status !== 'accepted' || second.status !== 'accepted') throw new Error('expected accepted');
    expect(first.events[0]?.storedAt).toBe('2026-11-25T14:00:00.000Z');
    expect(second.events[0]?.storedAt).toBe('2026-11-25T14:00:01.000Z');
  });

  test('a rejection carries the clock time', ({ eventStore }) => {
    const clock = settableClock('2026-11-25T14:00:00.000Z');
    const store = createEventStore({
      db: eventStore.db,
      registry: [...shippedEventTypes, ...testEventTypes],
      logRejection: jsonLinesLog(eventStore.logPath),
      now: clock.now,
    });
    store.append({ nonsense: true });
    const lines = readFileSync(eventStore.logPath, 'utf8')
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as RejectionEntry);
    expect(lines.at(-1)?.time).toBe('2026-11-25T14:00:00.000Z');
  });

  test('a store without a clock stamps the real time', ({ eventStore }) => {
    const before = Date.now();
    const result = eventStore.store.append(write(eng, 0, 'k-clock-3', [noted]));
    if (result.status !== 'accepted') throw new Error('expected accepted');
    const at = new Date(result.events[0]?.storedAt ?? '').getTime();
    expect(Math.abs(at - before)).toBeLessThan(5000);
  });

  test('the domain gets the same instant that is stamped as storedAt (R4)', ({ eventStore }) => {
    const seen: Date[] = [];
    const domain: Domain = {
      creationKind: () => undefined,
      idPrefix: () => undefined,
      checkSubject: () => undefined,
      apply: (sent, _db, _firstSequence, now) => {
        seen.push(now);
        return { ok: true, events: sent.events };
      },
      project: () => undefined,
    };
    const store = createEventStore({
      db: eventStore.db,
      registry: [...shippedEventTypes, ...testEventTypes],
      logRejection: () => undefined,
      domain,
      now: () => new Date('2026-12-03T14:00:00.000Z'),
    });
    const result = store.append(write(eng, 0, 'k-clock-4', [noted]));
    if (result.status !== 'accepted') throw new Error('expected accepted');
    expect(seen[0]?.toISOString()).toBe(result.events[0]?.storedAt);
  });
});
