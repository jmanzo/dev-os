import { describe, expect } from 'vitest';
import type { AppendResult } from '../../../src/core/events/index.ts';
import { appendNow, appendTo, createEngagement, createOrganization, idOf, test, versionNow } from '../../support/crm-store.ts';
import type { DailyStore } from '../../support/crm-store.ts';
import { bogota } from '../../support/clock.ts';
import { accepted, callIntent } from '../../support/intents.ts';

const rejected = (field: string, rule: string) => ({ status: 'rejected', reason: 'invalid', field, rule });
const upwork = { kind: 'source', id: 'upwork' } as const;

function setUp(dailyStore: DailyStore) {
  dailyStore.clock.set(bogota('2026-12-03'));
  const organizationId = idOf(createOrganization(dailyStore.store, 'Northwind Example Co', 'k-mr-org'));
  const engagementId = idOf(createEngagement(dailyStore.store, { organizationId, name: 'Store rebuild', source: 'upwork' }, 'k-mr-eng'));
  return { organizationId, engagementId, engagement: { kind: 'engagement', id: engagementId } as const };
}

const spend = (dailyStore: DailyStore, key: string, extra: Record<string, unknown> = {}) => {
  const source = typeof extra.source === 'string' ? extra.source : 'upwork';
  return {
    source,
    version: versionNow(dailyStore.store, { kind: 'source', id: source.trim().toLowerCase() }),
    idempotencyKey: key,
    date: '2026-12-01',
    amount: '14.99',
    description: '80 connects',
    ...extra,
  };
};

function firstSequence(result: AppendResult | ReturnType<typeof callIntent>): number {
  if (result.status !== 'accepted' || !('events' in result)) throw new Error(`expected accepted, got ${JSON.stringify(result)}`);
  return (result.events as { sequence: number }[])[0]?.sequence ?? 0;
}

describe('spend rules (R6)', () => {
  test('a spend is stored on its source subject, in cents, with the source normalized', ({ dailyStore }) => {
    setUp(dailyStore);
    const result = accepted(callIntent(dailyStore, 'add_spend', spend(dailyStore, 'k-mr-1')));
    expect(result).toMatchObject({ subject: upwork, events: [{ subject: upwork, type: 'spend_added', data: { date: '2026-12-01', amountCents: 1499, source: 'upwork', description: '80 connects' } }] });
    const again = accepted(callIntent(dailyStore, 'add_spend', { ...spend(dailyStore, 'k-mr-2'), source: 'Upwork ', version: result.version }));
    expect(again).toMatchObject({ subject: upwork, events: [{ data: { source: 'upwork' } }] });
  });

  test('a near match is rejected until confirmed', ({ dailyStore }) => {
    setUp(dailyStore);
    const before = dailyStore.snapshot();
    const result = callIntent(dailyStore, 'add_spend', spend(dailyStore, 'k-mr-3', { source: 'upwrok' }));
    expect(result).toMatchObject(rejected('source', 'near_match'));
    expect(result).toHaveProperty('nearMatches', expect.arrayContaining(['upwork']) as unknown);
    expect(dailyStore.snapshot()).toEqual(before);
    accepted(callIntent(dailyStore, 'add_spend', spend(dailyStore, 'k-mr-4', { source: 'upwrok', confirmNewSource: true })));
  });

  test('limits and ranges: source, description and amount', ({ dailyStore }) => {
    setUp(dailyStore);
    const before = dailyStore.snapshot();
    expect(callIntent(dailyStore, 'add_spend', spend(dailyStore, 'k-mr-5', { source: 'a'.repeat(61) }))).toEqual(rejected('source', 'too_long: 60'));
    expect(callIntent(dailyStore, 'add_spend', spend(dailyStore, 'k-mr-6', { description: '  ' }))).toEqual(rejected('description', 'empty'));
    expect(callIntent(dailyStore, 'add_spend', spend(dailyStore, 'k-mr-7', { amount: '0' }))).toEqual(rejected('amount', 'out_of_range: 1-100000000'));
    expect(dailyStore.snapshot()).toEqual(before);
  });

  test('append_events: a spend whose source does not match its subject is other_source', ({ dailyStore }) => {
    setUp(dailyStore);
    const before = dailyStore.snapshot();
    const result = appendTo(dailyStore.store, upwork, 0, 'k-mr-8', [{ type: 'spend_added', data: { date: '2026-12-01', amountCents: 500, source: 'ads', description: 'Ads' } }]);
    expect(result).toEqual(rejected('events[0].data.source', 'other_source'));
    expect(dailyStore.snapshot()).toEqual(before);
  });

  test('append_events: a second source text with the same slug is other_source', ({ dailyStore }) => {
    setUp(dailyStore);
    const subject = { kind: 'source', id: 'referido-de-ana' } as const;
    const first = appendTo(dailyStore.store, subject, 0, 'k-mr-9', [{ type: 'spend_added', data: { date: '2026-12-01', amountCents: 500, source: 'referido de ana', description: 'Gift', confirmNewSource: true } }]);
    expect(first).toMatchObject({ status: 'accepted' });
    const before = dailyStore.snapshot();
    const second = appendNow(dailyStore.store, subject, 'k-mr-10', [{ type: 'spend_added', data: { date: '2026-12-01', amountCents: 500, source: 'referido-de-ana', description: 'Gift', confirmNewSource: true } }]);
    expect(second).toEqual(rejected('events[0].data.source', 'other_source'));
    expect(dailyStore.snapshot()).toEqual(before);
  });

  test('a spend can be voided on its source, and then no longer counts', ({ dailyStore }) => {
    setUp(dailyStore);
    const spendOf = () => (callIntent(dailyStore, 'acquisition_report', {}) as unknown as { rows: { source: string | null; spend: string }[] }).rows.find((row) => row.source === 'upwork')?.spend;
    const sequence = firstSequence(callIntent(dailyStore, 'add_spend', spend(dailyStore, 'k-mr-11')));
    expect(spendOf()).toBe('14.99');
    expect(appendNow(dailyStore.store, upwork, 'k-mr-12', [{ type: 'event_voided', data: { reason: 'wrong amount' }, voids: sequence }])).toMatchObject({ status: 'accepted' });
    expect(spendOf()).toBe('0.00');
  });
});

describe('payment rules (R6)', () => {
  test('an unknown engagement is not_found, and a marked one is created_in_error', ({ dailyStore }) => {
    const { engagement } = setUp(dailyStore);
    const payment = (engagementId: string, key: string) => ({ engagementId, version: versionNow(dailyStore.store, { kind: 'engagement', id: engagementId }), idempotencyKey: key, date: '2026-12-01', net: '10.00' });
    expect(callIntent(dailyStore, 'add_payment', payment('eng_404', 'k-mr-13'))).toEqual(rejected('engagementId', 'not_found'));
    appendNow(dailyStore.store, engagement, 'k-mr-14', [{ type: 'created_in_error', data: { reason: 'duplicate' } }]);
    const before = dailyStore.snapshot();
    expect(callIntent(dailyStore, 'add_payment', payment(engagement.id, 'k-mr-15'))).toEqual(rejected('engagementId', 'created_in_error'));
    expect(dailyStore.snapshot()).toEqual(before);
  });

  test('a payment with no gross stores no grossCents, and can be voided', ({ dailyStore }) => {
    const { engagement } = setUp(dailyStore);
    const result = accepted(callIntent(dailyStore, 'add_payment', { engagementId: engagement.id, version: versionNow(dailyStore.store, engagement), idempotencyKey: 'k-mr-16', date: '2026-12-01', net: '460.00' }));
    expect(result.events[0]?.data).toEqual({ date: '2026-12-01', netCents: 46000 });
    const sequence = result.events[0]?.sequence ?? 0;
    expect(appendNow(dailyStore.store, engagement, 'k-mr-17', [{ type: 'event_voided', data: { reason: 'wrong engagement' }, voids: sequence }])).toMatchObject({ status: 'accepted' });
  });
});
