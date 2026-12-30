import { describe, expect } from 'vitest';
import type { Subject } from '../../../src/core/events/subject.ts';
import { test, write } from '../../support/event-store-fixture.ts';

const noted = (note: string): { type: string; data: Record<string, unknown> } => ({
  type: 'test_noted',
  data: { note },
});

function seed(store: { append(input: unknown): { status: string; version?: number } }, subject: Subject, key: string, version: number, notes: string[]): number {
  const result = store.append(write(subject, version, key, notes.map(noted)));
  if (result.status !== 'accepted' || result.version === undefined) throw new Error('seed was not accepted');
  return result.version;
}

describe('a read is scoped and returns a version (US6, FR-024, FR-025)', () => {
  test('only the subject events, ascending, with its version', ({ eventStore }) => {
    const { store } = eventStore;
    const a = { kind: 'engagement' as const, id: 'eng-A' };
    const b = { kind: 'engagement' as const, id: 'eng-B' };
    let va = seed(store, a, 'k-read-1', 0, ['a1']);
    const vb = seed(store, b, 'k-read-2', 0, ['b1']);
    va = seed(store, a, 'k-read-3', va, ['a2', 'a3']);
    const result = store.read(a);
    expect(result.events.map((event) => event.data.note)).toEqual(['a1', 'a2', 'a3']);
    expect(result.version).toBe(va);
    expect(store.read(b).version).toBe(vb);
  });

  test('after returns only later events, with the current version', ({ eventStore }) => {
    const { store } = eventStore;
    const a = { kind: 'engagement' as const, id: 'eng-A' };
    const v1 = seed(store, a, 'k-read-4', 0, ['a1']);
    const v2 = seed(store, a, 'k-read-5', v1, ['a2', 'a3']);
    expect(store.read(a, { after: v1 })).toMatchObject({ version: v2 });
    expect(store.read(a, { after: v1 }).events.map((event) => event.data.note)).toEqual(['a2', 'a3']);
    expect(store.read(a, { after: 0 })).toEqual(store.read(a));
    expect(store.read(a, { after: v2 })).toEqual({ events: [], version: v2 });
    expect(store.read(a, { after: v2 + 10 })).toEqual({ events: [], version: v2 });
  });

  test('a subject with no events has version 0', ({ eventStore }) => {
    expect(eventStore.store.read({ kind: 'organization', id: 'org-001' })).toEqual({ events: [], version: 0 });
  });

  test('the same id under two kinds is two subjects', ({ eventStore }) => {
    const { store } = eventStore;
    const contact = { kind: 'contact' as const, id: 'x-001' };
    const engagement = { kind: 'engagement' as const, id: 'x-001' };
    const vc = seed(store, contact, 'k-read-6', 0, ['c']);
    seed(store, engagement, 'k-read-7', 0, ['e1', 'e2']);
    expect(store.read(contact).version).toBe(vc);
    expect(store.read(contact).events).toHaveLength(1);
    expect(store.read(engagement).events).toHaveLength(2);
  });

  test('an invalid subject or after throws a TypeError naming the field, and logs nothing', ({ eventStore }) => {
    const { store } = eventStore;
    const good = { kind: 'engagement' as const, id: 'eng-A' };
    const cases: [() => unknown, string][] = [
      [() => store.read({ kind: 'deal' as 'engagement', id: 'x' }), 'subject.kind'],
      [() => store.read({ kind: 'engagement', id: 'a b' }), 'subject.id'],
      [() => store.read(good, { after: -1 }), 'after'],
      [() => store.read(good, { after: 1.5 }), 'after'],
    ];
    for (const [run, field] of cases) {
      expect(run).toThrow(TypeError);
      expect(run).toThrow(field);
    }
    expect(eventStore.logLines()).toEqual([]);
  });

  test('Spanish text and emoji round trip byte for byte', ({ eventStore }) => {
    const { store } = eventStore;
    const subject = { kind: 'engagement' as const, id: 'eng-A' };
    const note = 'Reunión con el cliente 🎉 — ñandú';
    seed(store, subject, 'k-read-8', 0, [note]);
    expect(store.read(subject).events[0]?.data.note).toBe(note);
  });
});
