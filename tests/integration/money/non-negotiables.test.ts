import { describe, expect } from 'vitest';
import { createEngagement, createOrganization, idOf, test, versionNow } from '../../support/crm-store.ts';
import type { DailyStore } from '../../support/crm-store.ts';
import { bogota } from '../../support/clock.ts';
import { accepted, callIntent } from '../../support/intents.ts';

const eventCount = (store: DailyStore) => (store.db.prepare('SELECT COUNT(*) AS count FROM event').get() as { count: number }).count;
const rejected = (field: string, rule: string) => ({ status: 'rejected', reason: 'invalid', field, rule });

function engagementIn(dailyStore: DailyStore): string {
  dailyStore.clock.set(bogota('2026-12-03'));
  const organizationId = idOf(createOrganization(dailyStore.store, 'Northwind Example Co', 'k-nn-org'));
  return idOf(createEngagement(dailyStore.store, { organizationId, name: 'Store rebuild', source: 'upwork' }, 'k-nn-eng'));
}

const spend = (version: number, key: string, extra: Record<string, unknown> = {}) => ({
  source: 'upwork',
  version,
  idempotencyKey: key,
  date: '2026-12-01',
  amount: '14.99',
  description: '80 connects',
  ...extra,
});

describe('the non-negotiable tests for spends and payments (FR-026)', () => {
  test('stale: a spend citing an old version of its source is rejected and stores nothing', ({ dailyStore }) => {
    engagementIn(dailyStore);
    const first = accepted(callIntent(dailyStore, 'add_spend', spend(0, 'k-nn-s1')));
    accepted(callIntent(dailyStore, 'add_spend', spend(first.version, 'k-nn-s2', { description: '40 connects' })));
    const before = dailyStore.snapshot();
    expect(callIntent(dailyStore, 'add_spend', spend(0, 'k-nn-s3', { description: '20 connects' }))).toMatchObject({ status: 'rejected', reason: 'stale' });
    expect(dailyStore.snapshot()).toEqual(before);
  });

  test('idempotent: a payment sent twice with one key is stored once', ({ dailyStore }) => {
    const engagementId = engagementIn(dailyStore);
    const input = { engagementId, version: versionNow(dailyStore.store, { kind: 'engagement', id: engagementId }), idempotencyKey: 'k-nn-p1', date: '2026-12-01', net: '460.00', gross: '520.00' };
    const count = eventCount(dailyStore);
    const first = accepted(callIntent(dailyStore, 'add_payment', input));
    expect(callIntent(dailyStore, 'add_payment', input)).toEqual(first);
    expect(eventCount(dailyStore)).toBe(count + 1);
  });

  test('invalid input stores nothing: gross below net, and dates in the future', ({ dailyStore }) => {
    const engagementId = engagementIn(dailyStore);
    const version = versionNow(dailyStore.store, { kind: 'engagement', id: engagementId });
    const before = dailyStore.snapshot();
    const payment = (key: string, extra: Record<string, unknown>) => ({ engagementId, version, idempotencyKey: key, date: '2026-12-01', net: '520.00', ...extra });
    expect(callIntent(dailyStore, 'add_payment', payment('k-nn-i1', { gross: '460.00' }))).toEqual(rejected('gross', 'gross_below_net'));
    expect(callIntent(dailyStore, 'add_spend', spend(0, 'k-nn-i2', { date: '2026-12-04' }))).toEqual(rejected('date', 'in_future'));
    expect(callIntent(dailyStore, 'add_payment', payment('k-nn-i3', { date: '2026-12-04' }))).toEqual(rejected('date', 'in_future'));
    expect(dailyStore.snapshot()).toEqual(before);
  });

  test('a description over 120 characters is rejected and stores nothing; 120 is accepted', ({ dailyStore }) => {
    engagementIn(dailyStore);
    const before = dailyStore.snapshot();
    expect(callIntent(dailyStore, 'add_spend', spend(0, 'k-nn-l1', { description: 'a'.repeat(121) }))).toEqual(rejected('description', 'too_long: 120'));
    expect(dailyStore.snapshot()).toEqual(before);
    accepted(callIntent(dailyStore, 'add_spend', spend(0, 'k-nn-l2', { description: 'a'.repeat(120) })));
  });
});
