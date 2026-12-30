import type Database from 'better-sqlite3';
import { describe, expect } from 'vitest';
import type { Domain } from '../../../src/core/events/domain.ts';
import { createEventStore } from '../../../src/core/events/event-store.ts';
import type { EventStore } from '../../../src/core/events/event-store.ts';
import { shippedEventTypes } from '../../../src/core/events/shipped-event-types.ts';
import { testEventTypes } from '../../support/event-test-types.ts';
import { test } from '../../support/temp-database.ts';

const notFound = { status: 'rejected', reason: 'invalid', field: 'subject.id', rule: 'not_found' } as const;

function fakeDomain(overrides: Partial<Domain> = {}): Domain {
  return {
    creationKind: (type) => (type === 'test_created' ? 'contact' : undefined),
    idPrefix: () => 'tst',
    checkSubject: (write) => (write.subject.id === 'tst_missing' ? notFound : undefined),
    apply: (write) => ({ ok: true, events: write.events }),
    project: () => undefined,
    ...overrides,
  };
}

function storeWith(db: Database.Database, domain: Domain): EventStore {
  return createEventStore({ db, registry: [...shippedEventTypes, ...testEventTypes], logRejection: () => undefined, domain });
}

function snapshot(db: Database.Database): unknown[] {
  return db.prepare('SELECT * FROM event ORDER BY sequence').all();
}

const creation = (key: string, extra: unknown[] = []) => ({
  subject: { kind: 'contact' },
  version: 0,
  idempotencyKey: key,
  events: [{ type: 'test_created', data: { note: 'new' } }, ...extra],
});

describe('the store calls the domain inside the write (R1, R2)', () => {
  test('a creation write gets a store-assigned ID, and an identical retry returns it', ({ tempDatabase }) => {
    const store = storeWith(tempDatabase.db, fakeDomain());
    store.append({ subject: { kind: 'contact', id: 'tst_other' }, version: 0, idempotencyKey: 'k-hook-0', events: [{ type: 'test_noted', data: { note: 'x' } }] });
    const first = store.append(creation('k-hook-1'));
    expect(first).toMatchObject({ status: 'accepted', version: 2, events: [{ sequence: 2, subject: { kind: 'contact', id: 'tst_2' } }] });
    expect(store.append(creation('k-hook-1'))).toEqual(first);
    expect(snapshot(tempDatabase.db)).toHaveLength(2);
  });

  test('a write with no subject ID must start with a creation type', ({ tempDatabase }) => {
    const store = storeWith(tempDatabase.db, fakeDomain());
    expect(
      store.append({ subject: { kind: 'contact' }, version: 0, idempotencyKey: 'k-hook-2', events: [{ type: 'test_noted', data: { note: 'x' } }] }),
    ).toEqual({ status: 'rejected', reason: 'invalid', field: 'subject.id', rule: 'missing' });
  });

  test('a creation type after the first event is refused', ({ tempDatabase }) => {
    const store = storeWith(tempDatabase.db, fakeDomain());
    expect(store.append(creation('k-hook-3', [{ type: 'test_created', data: { note: 'again' } }]))).toEqual({
      status: 'rejected',
      reason: 'invalid',
      field: 'events[1].type',
      rule: 'creation_not_first',
    });
  });

  test('a creation write must cite version 0', ({ tempDatabase }) => {
    const store = storeWith(tempDatabase.db, fakeDomain());
    expect(store.append({ ...creation('k-hook-4'), version: 1 })).toEqual({
      status: 'rejected',
      reason: 'invalid',
      field: 'version',
      rule: 'must_be_zero',
    });
  });

  test('checkSubject runs before the stale check', ({ tempDatabase }) => {
    const store = storeWith(tempDatabase.db, fakeDomain());
    expect(
      store.append({ subject: { kind: 'contact', id: 'tst_missing' }, version: 9, idempotencyKey: 'k-hook-5', events: [{ type: 'test_noted', data: { note: 'x' } }] }),
    ).toEqual(notFound);
  });

  test('a rejection from apply stores nothing', ({ tempDatabase }) => {
    const store = storeWith(
      tempDatabase.db,
      fakeDomain({ apply: () => ({ status: 'rejected', reason: 'invalid', field: 'events[0].data.note', rule: 'empty' }) }),
    );
    const before = snapshot(tempDatabase.db);
    expect(store.append(creation('k-hook-6'))).toMatchObject({ rule: 'empty' });
    expect(snapshot(tempDatabase.db)).toEqual(before);
  });

  test('project runs in the same transaction: a throw stores nothing', ({ tempDatabase }) => {
    const store = storeWith(
      tempDatabase.db,
      fakeDomain({
        project: () => {
          throw new Error('projection failed');
        },
      }),
    );
    expect(() => store.append(creation('k-hook-7'))).toThrow('projection failed');
    expect(snapshot(tempDatabase.db)).toEqual([]);
  });

  test('events returned by apply are stored with their data, and the fingerprint is the write as sent', ({ tempDatabase }) => {
    const store = storeWith(
      tempDatabase.db,
      fakeDomain({ apply: (write) => ({ ok: true, events: write.events.map((event) => ({ ...event, data: { note: 'normalized' } })) }) }),
    );
    const first = store.append(creation('k-hook-8'));
    expect(first).toMatchObject({ status: 'accepted', events: [{ data: { note: 'normalized' } }] });
    expect(store.append(creation('k-hook-8'))).toEqual(first);
    expect(store.append({ ...creation('k-hook-8'), events: [{ type: 'test_created', data: { note: 'normalized' } }] })).toEqual({
      status: 'rejected',
      reason: 'key_conflict',
    });
  });

  test('apply receives the first sequence of the write', ({ tempDatabase }) => {
    const seen: number[] = [];
    const store = storeWith(
      tempDatabase.db,
      fakeDomain({
        apply: (write, _db, firstSequence) => {
          seen.push(firstSequence);
          return { ok: true, events: write.events };
        },
      }),
    );
    store.append(creation('k-hook-9', [{ type: 'test_noted', data: { note: 'b' } }]));
    store.append(creation('k-hook-10'));
    expect(seen).toEqual([1, 3]);
  });

  test('a creation type for another kind is not allowed for the subject kind', ({ tempDatabase }) => {
    const store = storeWith(tempDatabase.db, fakeDomain());
    expect(store.append({ ...creation('k-hook-11'), subject: { kind: 'organization' } })).toEqual({
      status: 'rejected',
      reason: 'invalid',
      field: 'events[0].type',
      rule: 'not_allowed_for_subject_kind: organization',
    });
    expect(snapshot(tempDatabase.db)).toEqual([]);
  });
});
