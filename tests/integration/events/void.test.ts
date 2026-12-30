import { describe, expect } from 'vitest';
import type { AppendResult } from '../../../src/core/events/event-store.ts';
import { test, write } from '../../support/event-store-fixture.ts';
import type { EventStoreFixture } from '../../support/event-store-fixture.ts';

const eng = { kind: 'engagement' as const, id: 'eng-001' };
const noted = (note: string): { type: string; data: Record<string, unknown> } => ({
  type: 'test_noted',
  data: { note },
});
const voidOf = (sequence: number): { type: string; data: Record<string, unknown>; voids: number } => ({
  type: 'event_voided',
  data: { reason: 'registrado por error' },
  voids: sequence,
});

function accepted(result: AppendResult): { version: number; events: { sequence: number }[] } {
  if (result.status !== 'accepted') throw new Error(`expected accepted, got ${JSON.stringify(result)}`);
  return result;
}

function setup(fixture: EventStoreFixture): { target: number; version: number } {
  const first = accepted(fixture.store.append(write(eng, 0, 'k-void-0', [noted('original')])));
  return { target: first.version, version: first.version };
}

describe('a correction voids an earlier event, which stays visible (US5, FR-021 to FR-023)', () => {
  test('voiding an event keeps it readable, unchanged, marked as voided', ({ eventStore }) => {
    const { target, version } = setup(eventStore);
    const voided = accepted(eventStore.store.append(write(eng, version, 'k-void-1', [voidOf(target)])));
    const voidSequence = voided.events[0]?.sequence;
    const { events } = eventStore.store.read(eng);
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ sequence: target, data: { note: 'original' }, voids: null, voidedBy: voidSequence });
    expect(events[1]).toMatchObject({ sequence: voidSequence, type: 'event_voided', voids: target, voidedBy: null });
  });

  test('every void_not_allowed case is rejected, stores nothing and logs the case', ({ eventStore }) => {
    const { store } = eventStore;
    const { target, version } = setup(eventStore);
    const other = { kind: 'engagement' as const, id: 'eng-002' };
    const otherVersion = accepted(store.append(write(other, 0, 'k-void-2', [noted('otra')]))).version;
    const voided = accepted(store.append(write(eng, version, 'k-void-3', [voidOf(target)])));
    const current = voided.version;
    const voidSequence = voided.events[0]?.sequence ?? 0;
    const cases: [string, unknown, number, string][] = [
      ['already_voided', write(eng, current, 'k-void-4', [voidOf(target)]), target, 'already_voided'],
      ['other_subject', write(other, otherVersion, 'k-void-5', [voidOf(target)]), target, 'other_subject'],
      ['not_found', write(eng, current, 'k-void-6', [voidOf(9999)]), 9999, 'not_found'],
      ['is_void', write(eng, current, 'k-void-7', [voidOf(voidSequence)]), voidSequence, 'is_void'],
    ];
    for (const [name, input, voids, expectedCase] of cases) {
      const before = eventStore.snapshot();
      const lines = eventStore.logLines().length;
      expect(store.append(input), name).toEqual({
        status: 'rejected',
        reason: 'void_not_allowed',
        voids,
        case: expectedCase,
      });
      expect(eventStore.snapshot(), name).toEqual(before);
      const after = eventStore.logLines();
      expect(after, name).toHaveLength(lines + 1);
      expect(after[after.length - 1], name).toMatchObject({ reason: 'void_not_allowed', detail: expectedCase });
    }
    expect(store.read(eng).events[0]).toMatchObject({ data: { note: 'original' }, voidedBy: voidSequence });
  });

  test('two voids of the same event in one write are rejected', ({ eventStore }) => {
    const { target, version } = setup(eventStore);
    const before = eventStore.snapshot();
    expect(
      eventStore.store.append(write(eng, version, 'k-void-8', [voidOf(target), voidOf(target)])),
    ).toMatchObject({ status: 'rejected', reason: 'void_not_allowed', case: 'already_voided' });
    expect(eventStore.snapshot()).toEqual(before);
  });

  test('a void without a reason or without voids is invalid', ({ eventStore }) => {
    const { target, version } = setup(eventStore);
    expect(
      eventStore.store.append(write(eng, version, 'k-void-9', [{ type: 'event_voided', data: {}, voids: target }])),
    ).toMatchObject({ reason: 'invalid', field: 'events[0].data.reason' });
    expect(
      eventStore.store.append(write(eng, version, 'k-void-10', [{ type: 'event_voided', data: { reason: 'x' } }])),
    ).toMatchObject({ reason: 'invalid', field: 'events[0].voids' });
  });

  test('an identical retry of an accepted void is a replay', ({ eventStore }) => {
    const { target, version } = setup(eventStore);
    const input = write(eng, version, 'k-void-11', [voidOf(target)]);
    const first = eventStore.store.append(input);
    const before = eventStore.snapshot();
    expect(eventStore.store.append(input)).toEqual(first);
    expect(eventStore.snapshot()).toEqual(before);
  });

  test('a voided event keeps its original content after every case (SC-005)', ({ eventStore }) => {
    const { target, version } = setup(eventStore);
    accepted(eventStore.store.append(write(eng, version, 'k-void-12', [voidOf(target)])));
    eventStore.store.append(write(eng, 99, 'k-void-13', [voidOf(target)]));
    const original = eventStore.store.read(eng).events.find((event) => event.sequence === target);
    expect(original?.data).toEqual({ note: 'original' });
  });

  test('a void can follow the voided content being written again', ({ eventStore }) => {
    const { target, version } = setup(eventStore);
    const voided = accepted(eventStore.store.append(write(eng, version, 'k-void-14', [voidOf(target)])));
    const again = accepted(eventStore.store.append(write(eng, voided.version, 'k-void-15', [noted('original')])));
    expect(eventStore.store.read(eng).events.at(-1)).toMatchObject({
      sequence: again.version,
      voidedBy: null,
    });
  });
});
