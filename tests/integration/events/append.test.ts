import { describe, expect } from 'vitest';
import { writeFingerprint } from '../../../src/core/events/canonical.ts';
import { test, write } from '../../support/event-store-fixture.ts';

const eng = { kind: 'engagement' as const, id: 'eng-001' };
const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

describe('the accepted path (FR-001 to FR-003, FR-008, US2-1)', () => {
  test('a write citing 0 to a subject with no events is accepted', ({ eventStore }) => {
    const result = eventStore.store.append(write(eng, 0, 'k-append-1', [{ type: 'test_noted', data: { note: 'hola' } }]));
    expect(result.status).toBe('accepted');
    if (result.status !== 'accepted') return;
    const [event] = result.events;
    expect(event?.sequence).toBeGreaterThanOrEqual(1);
    expect(event?.storedAt).toMatch(iso);
    expect(event?.voids).toBeNull();
    expect(event?.voidedBy).toBeNull();
    expect(event?.subject).toEqual(eng);
    expect(result.version).toBe(event?.sequence);
  });

  test('three events get consecutive, increasing sequences in order', ({ eventStore }) => {
    const result = eventStore.store.append(
      write(eng, 0, 'k-append-2', [
        { type: 'test_noted', data: { note: 'a' } },
        { type: 'test_noted', data: { note: 'b' } },
        { type: 'test_noted', data: { note: 'c' } },
      ]),
    );
    if (result.status !== 'accepted') throw new Error('expected accepted');
    const sequences = result.events.map((event) => event.sequence);
    expect(sequences[1]).toBe((sequences[0] ?? 0) + 1);
    expect(sequences[2]).toBe((sequences[1] ?? 0) + 1);
    expect(result.events.map((event) => event.data)).toEqual([{ note: 'a' }, { note: 'b' }, { note: 'c' }]);
    expect(result.version).toBe(sequences[2]);
  });

  test('read returns exactly the accepted events, with the same version', ({ eventStore }) => {
    const result = eventStore.store.append(write(eng, 0, 'k-append-3', [{ type: 'test_noted', data: { note: 'a' } }]));
    if (result.status !== 'accepted') throw new Error('expected accepted');
    expect(eventStore.store.read(eng)).toEqual({ events: result.events, version: result.version });
  });

  test('Spanish text and emoji read back byte for byte', ({ eventStore }) => {
    const note = 'Reunión con el cliente 🎉 — ñandú';
    eventStore.store.append(write(eng, 0, 'k-append-4', [{ type: 'test_noted', data: { note } }]));
    expect(eventStore.store.read(eng).events[0]?.data.note).toBe(note);
  });

  test('every stored row carries the key and the fingerprint of its write', ({ eventStore }) => {
    const input = write(eng, 0, 'k-append-5', [
      { type: 'test_noted', data: { note: 'a' } },
      { type: 'test_noted', data: { note: 'b' } },
    ]);
    eventStore.store.append(input);
    const rows = eventStore.db
      .prepare<[], { idempotency_key: string; write_fingerprint: string }>(
        'SELECT idempotency_key, write_fingerprint FROM event',
      )
      .all();
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.idempotency_key).toBe('k-append-5');
      expect(row.write_fingerprint).toBe(writeFingerprint(input));
    }
  });
});
