import { describe, expect } from 'vitest';
import type { AppendResult } from '../../../src/core/events/event-store.ts';
import { test, write } from '../../support/event-store-fixture.ts';

const eng = { kind: 'engagement' as const, id: 'eng-001' };
const noted = (note: string): { type: string; data: Record<string, unknown> } => ({
  type: 'test_noted',
  data: { note },
});

function accepted(result: AppendResult): { version: number } {
  if (result.status !== 'accepted') throw new Error(`expected accepted, got ${JSON.stringify(result)}`);
  return result;
}

describe('retrying a write never duplicates it (US3, FR-012 to FR-015)', () => {
  test('an identical write sent 10 more times returns the original result and stores nothing', ({ eventStore }) => {
    const { store } = eventStore;
    const input = write(eng, 0, 'k-idem-1', [noted('a'), noted('b'), noted('c')]);
    const first = store.append(input);
    const before = eventStore.snapshot();
    for (let n = 0; n < 10; n += 1) expect(store.append(input)).toEqual(first);
    expect(eventStore.snapshot()).toEqual(before);
    expect(before.rows).toHaveLength(3);
    expect(store.read(eng).version).toBe(accepted(first).version);
  });

  test('a replay after the subject moved on is the original result, not stale', ({ eventStore }) => {
    const { store } = eventStore;
    const input = write(eng, 0, 'k-idem-2', [noted('a')]);
    const first = accepted(store.append(input));
    accepted(store.append(write(eng, first.version, 'k-idem-3', [noted('b')])));
    expect(store.append(input)).toEqual(store.append(input));
    expect(store.append(input)).toMatchObject({ status: 'accepted', version: first.version });
  });

  test('the key order inside data does not matter', ({ eventStore }) => {
    const { store } = eventStore;
    const first = store.append(write(eng, 0, 'k-idem-4', [{ type: 'test_noted', data: { note: 'a', count: 1 } }]));
    const again = store.append(write(eng, 0, 'k-idem-4', [{ type: 'test_noted', data: { count: 1, note: 'a' } }]));
    expect(again).toEqual(first);
    expect(eventStore.snapshot().rows).toHaveLength(1);
  });

  test('the same key with different content is a key_conflict, on this subject or another', ({ eventStore }) => {
    const { store } = eventStore;
    accepted(store.append(write(eng, 0, 'k-idem-5', [noted('a')])));
    const before = eventStore.snapshot();
    expect(store.append(write(eng, 0, 'k-idem-5', [noted('different')]))).toEqual({
      status: 'rejected',
      reason: 'key_conflict',
    });
    expect(store.append(write({ kind: 'engagement', id: 'eng-002' }, 0, 'k-idem-5', [noted('a')]))).toEqual({
      status: 'rejected',
      reason: 'key_conflict',
    });
    expect(eventStore.snapshot()).toEqual(before);
  });

  test('a missing or badly formed key is invalid, naming the field', ({ eventStore }) => {
    const { store } = eventStore;
    const base = { subject: eng, version: 0, events: [noted('a')] };
    for (const key of [undefined, '', 'x'.repeat(129), 'has space']) {
      const input = key === undefined ? base : { ...base, idempotencyKey: key };
      expect(store.append(input)).toMatchObject({ status: 'rejected', reason: 'invalid', field: 'idempotencyKey' });
    }
  });

  test('a rejected write does not consume its key (FR-015)', ({ eventStore }) => {
    const { store } = eventStore;
    const v1 = accepted(store.append(write(eng, 0, 'k-idem-6', [noted('a')]))).version;
    accepted(store.append(write(eng, v1, 'k-idem-7', [noted('b')])));
    expect(store.append(write(eng, v1, 'k-idem-8', [{ type: 'test_noted', data: {} }]))).toMatchObject({
      reason: 'invalid',
    });
    expect(store.append(write(eng, v1, 'k-idem-8', [noted('c')]))).toMatchObject({ reason: 'stale' });
    const current = store.read(eng).version;
    expect(store.append(write(eng, current, 'k-idem-8', [noted('c')])).status).toBe('accepted');
  });

  test('an invalid write is invalid even when its key belongs to another write', ({ eventStore }) => {
    const { store } = eventStore;
    accepted(store.append(write(eng, 0, 'k-idem-9', [noted('a')])));
    expect(store.append(write(eng, 0, 'k-idem-9', [{ type: 'test_noted', data: { note: 5 } }]))).toMatchObject({
      status: 'rejected',
      reason: 'invalid',
    });
  });
});
