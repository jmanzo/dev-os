import { describe, expect } from 'vitest';
import { appendNow, createEngagement, createOrganization, idOf, readState, test } from '../../support/crm-store.ts';
import { bogota } from '../../support/clock.ts';
import { callIntent } from '../../support/intents.ts';

describe('a contract date gives an engagement a contract (R10)', () => {
  test('a paused engagement never active is a prospect until it is dated, and again once the date is voided', ({ dailyStore }) => {
    const { store, db, clock } = dailyStore;
    clock.set(bogota('2026-04-01'));
    const org = idOf(createOrganization(store, 'Example Pottery Co', 'k-hc-org'));
    const subject = { kind: 'engagement', id: idOf(createEngagement(store, { organizationId: org, name: 'Old store', stage: 'paused', source: 'referral' }, 'k-hc-eng')) } as const;
    clock.set(bogota('2026-12-03'));
    expect(readState(db, subject).state).toMatchObject({ hasContract: false });
    const set = appendNow(store, subject, 'k-hc-1', [{ type: 'contract_date_set', data: { date: '2026-05-10' } }]);
    expect(readState(db, subject).state).toMatchObject({ hasContract: true });
    const report = callIntent(dailyStore, 'acquisition_report', { from: '2026-05-10', to: '2026-05-10' });
    expect(report).toMatchObject({ rows: [{ source: 'referral', acquisitions: 1 }] });
    appendNow(store, subject, 'k-hc-2', [{ type: 'engagement_closed', data: { closeReason: 'completed' } }]);
    expect(appendNow(store, subject, 'k-hc-3', [{ type: 'engagement_reopened', data: { stage: 'contacted' } }])).toEqual({
      status: 'rejected',
      reason: 'invalid',
      field: 'subject.id',
      rule: 'use_new_engagement',
    });
    const sequence = set.status === 'accepted' ? (set.events[0]?.sequence ?? 0) : 0;
    appendNow(store, subject, 'k-hc-4', [{ type: 'event_voided', data: { reason: 'not a client' }, voids: sequence }]);
    expect(readState(db, subject).state).toMatchObject({ hasContract: false });
  });
});
