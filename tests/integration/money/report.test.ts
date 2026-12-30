import { describe, expect } from 'vitest';
import { appendNow, createEngagement, createOrganization, idOf, test, versionNow } from '../../support/crm-store.ts';
import type { DailyStore } from '../../support/crm-store.ts';
import { bogota } from '../../support/clock.ts';
import { accepted, callIntent } from '../../support/intents.ts';

type World = { engagement(org: string, name: string, data: Record<string, unknown>, on: string): string };

function world(dailyStore: DailyStore): World & { org(name: string, on: string): string } {
  let counter = 0;
  const key = () => `k-rep-${String((counter += 1))}`;
  return {
    org(name, on) {
      dailyStore.clock.set(bogota(on));
      return idOf(createOrganization(dailyStore.store, name, key()));
    },
    engagement(org, name, data, on) {
      dailyStore.clock.set(bogota(on));
      return idOf(createEngagement(dailyStore.store, { organizationId: org, name, ...data }, key()));
    },
  };
}

function build(dailyStore: DailyStore) {
  const { store, clock } = dailyStore;
  const w = world(dailyStore);
  let counter = 0;
  const key = () => `k-rep-w-${String((counter += 1))}`;
  const engagementSubject = (id: string) => ({ kind: 'engagement', id }) as const;
  const activate = (id: string, on: string) => {
    clock.set(bogota(on));
    appendNow(store, engagementSubject(id), key(), [{ type: 'stage_changed', data: { stage: 'active' } }]);
  };
  const pay = (id: string, on: string, net: string, gross?: string) => {
    clock.set(bogota(on));
    return accepted(callIntent(dailyStore, 'add_payment', { engagementId: id, version: versionNow(store, engagementSubject(id)), idempotencyKey: key(), date: on, net, ...(gross ? { gross } : {}) }));
  };
  const spend = (source: string, on: string, amount: string) => {
    clock.set(bogota(on));
    accepted(callIntent(dailyStore, 'add_spend', { source, version: versionNow(store, { kind: 'source', id: source }), idempotencyKey: key(), date: on, amount, description: 'Connects', confirmNewSource: true }));
  };

  const a = w.org('Northwind Example Co', '2026-06-01');
  const b = w.org('Example Pottery Co', '2026-06-01');
  const c = w.org('Contoso Example Co', '2026-06-01');
  const d = w.org('Fabrikam Example Co', '2026-06-01');
  const e = w.org('Tailspin Example Co', '2026-06-01');
  const f = w.org('Adatum Example Co', '2026-06-01');

  const a1 = w.engagement(a, 'Store rebuild', { stage: 'contacted', source: 'upwork' }, '2026-06-10');
  spend('upwork', '2026-06-15', '100.00');
  const b1 = w.engagement(b, 'Theme', { stage: 'active', source: 'upwork' }, '2026-07-02');
  spend('upwork', '2026-07-05', '50.00');
  const e1 = w.engagement(e, 'Audit', { stage: 'contacted' }, '2026-07-09');
  const f1 = w.engagement(f, 'Duplicate', { stage: 'active', source: 'upwork' }, '2026-07-10');
  activate(a1, '2026-07-15');
  pay(b1, '2026-07-20', '300.00', '330.00');
  pay(f1, '2026-07-25', '999.00');
  appendNow(store, engagementSubject(f1), key(), [{ type: 'created_in_error', data: { reason: 'duplicate' } }]);
  pay(a1, '2026-08-01', '1000.00');
  const c1 = w.engagement(c, 'Landing page', { stage: 'contacted', source: 'referral' }, '2026-08-03');
  spend('upwork', '2026-08-20', '27.00');
  spend('referral', '2026-08-25', '20.00');
  const voided = pay(a1, '2026-09-01', '520.00');
  appendNow(store, engagementSubject(a1), key(), [{ type: 'event_voided', data: { reason: 'wrong amount' }, voids: voided.events[0]?.sequence ?? 0 }]);
  const b2 = w.engagement(b, 'Second store', { stage: 'active', source: 'referral', earlierEngagementId: b1 }, '2026-09-05');
  pay(b2, '2026-09-10', '230.00');
  spend('upwork', '2026-10-01', '10.00');
  const d1 = w.engagement(d, 'Migration', { stage: 'contacted', source: 'upwork' }, '2026-10-02');
  activate(d1, '2026-10-05');
  pay(d1, '2026-10-20', '700.00');
  clock.set(bogota('2026-12-03'));
  return { c1, e1 };
}

const upwork = { kind: 'source', id: 'upwork' };
const referral = { kind: 'source', id: 'referral' };

describe('acquisition_report against figures computed by hand (US2)', () => {
  test('all time and the third quarter', ({ dailyStore }) => {
    build(dailyStore);
    const versionOf = (subject: { kind: string; id: string }) => versionNow(dailyStore.store, subject as never);
    expect(callIntent(dailyStore, 'acquisition_report', {})).toEqual({
      status: 'ok',
      period: { from: null, to: null },
      rows: [
        { source: 'upwork', subject: upwork, version: versionOf(upwork), spend: '187.00', prospects: 3, acquisitions: 3, acquisitionCost: '62.33', netReceived: '2000.00', roi: '9.7x' },
        { source: 'referral', subject: referral, version: versionOf(referral), spend: '20.00', prospects: 2, acquisitions: 0, acquisitionCost: 'n/a', netReceived: '230.00', roi: '10.5x' },
        { source: null, subject: null, version: null, spend: '0.00', prospects: 1, acquisitions: 0, acquisitionCost: 'n/a', netReceived: '0.00', roi: 'n/a' },
      ],
    });
    expect(callIntent(dailyStore, 'acquisition_report', { from: '2026-07-01', to: '2026-09-30' })).toEqual({
      status: 'ok',
      period: { from: '2026-07-01', to: '2026-09-30' },
      rows: [
        { source: 'upwork', subject: upwork, version: versionOf(upwork), spend: '77.00', prospects: 1, acquisitions: 2, acquisitionCost: '38.50', netReceived: '1300.00', roi: '15.9x' },
        { source: 'referral', subject: referral, version: versionOf(referral), spend: '20.00', prospects: 2, acquisitions: 0, acquisitionCost: 'n/a', netReceived: '230.00', roi: '10.5x' },
        { source: null, subject: null, version: null, spend: '0.00', prospects: 1, acquisitions: 0, acquisitionCost: 'n/a', netReceived: '0.00', roi: 'n/a' },
      ],
    });
  });

  test('the version on a row is the one add_spend cites', ({ dailyStore }) => {
    build(dailyStore);
    const report = callIntent(dailyStore, 'acquisition_report', {}) as unknown as { rows: { source: string | null; version: number | null }[] };
    const version = report.rows.find((row) => row.source === 'upwork')?.version;
    expect(version).toBe(versionNow(dailyStore.store, { kind: 'source', id: 'upwork' }));
    accepted(callIntent(dailyStore, 'add_spend', { source: 'upwork', version, idempotencyKey: 'k-rep-cite', date: '2026-12-01', amount: '5.00', description: 'Connects' }));
  });
});
