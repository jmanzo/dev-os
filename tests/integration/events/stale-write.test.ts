import { describe, expect } from 'vitest';
import type { AppendResult } from '../../../src/core/events/event-store.ts';
import { test, write } from '../../support/event-store-fixture.ts';

const eng = { kind: 'engagement' as const, id: 'eng-001' };
const noted = (note: string): { type: string; data: Record<string, unknown> } => ({
  type: 'test_noted',
  data: { note },
});

function accepted(result: AppendResult): { version: number; events: { sequence: number }[] } {
  if (result.status !== 'accepted') throw new Error(`expected accepted, got ${JSON.stringify(result)}`);
  return result;
}

describe('a stale write is rejected with the current state (US2, FR-008 to FR-011)', () => {
  test('citing an old version stores nothing and returns what changed', ({ eventStore }) => {
    const { store } = eventStore;
    const v1 = accepted(store.append(write(eng, 0, 'k-stale-1', [noted('uno')]))).version;
    const second = accepted(store.append(write(eng, v1, 'k-stale-2', [noted('dos')])));
    const before = eventStore.snapshot();
    const result = store.append(write(eng, v1, 'k-stale-3', [noted('tres')]));
    expect(result).toEqual({
      status: 'rejected',
      reason: 'stale',
      version: second.version,
      events: store.read(eng, { after: v1 }).events,
      more: false,
    });
    expect(result.status === 'rejected' && result.reason === 'stale' && result.events).toHaveLength(1);
    expect(eventStore.snapshot()).toEqual(before);
  });

  test('a write with no version is invalid, naming the field', ({ eventStore }) => {
    const result = eventStore.store.append({
      subject: eng,
      idempotencyKey: 'k-stale-4',
      events: [noted('x')],
    });
    expect(result).toMatchObject({ status: 'rejected', reason: 'invalid', field: 'version' });
  });

  test('a write to one engagement leaves another engagement version unchanged', ({ eventStore }) => {
    const { store } = eventStore;
    const a = { kind: 'engagement' as const, id: 'eng-A' };
    const b = { kind: 'engagement' as const, id: 'eng-B' };
    const va = accepted(store.append(write(a, 0, 'k-stale-5', [noted('a')]))).version;
    accepted(store.append(write(b, 0, 'k-stale-6', [noted('b')])));
    expect(store.read(a).version).toBe(va);
    expect(store.append(write(a, va, 'k-stale-7', [noted('a2')])).status).toBe('accepted');
  });

  test('a contact and an engagement have separate versions (US2-6)', ({ eventStore }) => {
    const { store } = eventStore;
    const contact = { kind: 'contact' as const, id: 'con-001' };
    const ve = accepted(store.append(write(eng, 0, 'k-stale-8', [noted('e')]))).version;
    const vc = accepted(store.append(write(contact, 0, 'k-stale-9', [noted('c')]))).version;
    expect(store.read(eng).version).toBe(ve);
    accepted(store.append(write(contact, vc, 'k-stale-10', [noted('c2')])));
    expect(store.read(eng).version).toBe(ve);
    expect(store.append(write(contact, vc, 'k-stale-11', [noted('c3')]))).toMatchObject({
      status: 'rejected',
      reason: 'stale',
    });
  });

  test('more than 50 events after the cited version: the 50 most recent, with more', ({ eventStore }) => {
    const { store } = eventStore;
    let version = 0;
    for (let n = 0; n < 60; n += 1) {
      version = accepted(store.append(write(eng, version, `k-stale-m-${String(n)}`, [noted(String(n))]))).version;
    }
    const result = store.append(write(eng, 0, 'k-stale-12', [noted('late')]));
    if (result.status !== 'rejected' || result.reason !== 'stale') throw new Error('expected stale');
    expect(result.events).toHaveLength(50);
    expect(result.more).toBe(true);
    expect(result.version).toBe(version);
    expect(result.events.map((event) => event.data.note)).toEqual(
      Array.from({ length: 50 }, (_, n) => String(n + 10)),
    );
    expect(store.read(eng, { after: 0 }).events).toHaveLength(60);
  });

  test('a version above the current one is stale with no events', ({ eventStore }) => {
    const { store } = eventStore;
    const v = accepted(store.append(write(eng, 0, 'k-stale-13', [noted('x')]))).version;
    expect(store.append(write(eng, v + 10, 'k-stale-14', [noted('y')]))).toEqual({
      status: 'rejected',
      reason: 'stale',
      version: v,
      events: [],
      more: false,
    });
  });

  test('the version of another subject does not help', ({ eventStore }) => {
    const { store } = eventStore;
    const other = { kind: 'engagement' as const, id: 'eng-other' };
    accepted(store.append(write(eng, 0, 'k-stale-15', [noted('x')])));
    const vo = accepted(store.append(write(other, 0, 'k-stale-16', [noted('y'), noted('z')]))).version;
    expect(store.append(write(eng, vo, 'k-stale-17', [noted('w')]))).toMatchObject({
      status: 'rejected',
      reason: 'stale',
    });
  });
});
