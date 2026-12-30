import { describe, expect } from 'vitest';
import { engagementState } from '../../../src/core/crm/lookups.ts';
import { appendNow, createEngagement, createOrganization, idOf, test } from '../../support/crm-store.ts';
import type { DailyStore } from '../../support/crm-store.ts';
import { bogota } from '../../support/clock.ts';
import { callIntent } from '../../support/intents.ts';

const rejected = (field: string, rule: string) => ({ status: 'rejected', reason: 'invalid', field, rule });
const dated = (date: string) => ({ type: 'contract_date_set', data: { date } });

let counter = 0;
const key = () => `k-cd-${String((counter += 1))}`;

function activeSince(dailyStore: DailyStore, day: string) {
  const { store, clock } = dailyStore;
  clock.set(bogota('2026-06-01'));
  const org = idOf(createOrganization(store, 'Northwind Example Co', key()));
  const subject = { kind: 'engagement', id: idOf(createEngagement(store, { organizationId: org, name: 'Store rebuild', stage: 'contacted', source: 'upwork' }, key())) } as const;
  clock.set(bogota(day));
  appendNow(store, subject, key(), [{ type: 'stage_changed', data: { stage: 'active' } }]);
  clock.set(bogota('2026-12-03'));
  return subject;
}

function acquisitions(dailyStore: DailyStore, from: string, to: string): number {
  const report = callIntent(dailyStore, 'acquisition_report', { from, to }) as unknown as { rows: { source: string | null; acquisitions: number }[] };
  return report.rows.find((row) => row.source === 'upwork')?.acquisitions ?? 0;
}

describe('a contract date dates a past contract (US4)', () => {
  test('it moves the acquisition, and voiding it moves it back', ({ dailyStore }) => {
    const subject = activeSince(dailyStore, '2026-11-24');
    expect(acquisitions(dailyStore, '2026-11-01', '2026-11-30')).toBe(1);
    const set = appendNow(dailyStore.store, subject, key(), [dated('2026-08-12')]);
    expect(set).toMatchObject({ status: 'accepted' });
    expect(engagementState(dailyStore.db, subject.id)?.givenContractDate).toBe('2026-08-12');
    expect(acquisitions(dailyStore, '2026-07-01', '2026-09-30')).toBe(1);
    expect(acquisitions(dailyStore, '2026-11-01', '2026-11-30')).toBe(0);
    const sequence = set.status === 'accepted' ? (set.events[0]?.sequence ?? 0) : 0;
    appendNow(dailyStore.store, subject, key(), [{ type: 'event_voided', data: { reason: 'wrong date' }, voids: sequence }]);
    expect(acquisitions(dailyStore, '2026-07-01', '2026-09-30')).toBe(0);
    expect(acquisitions(dailyStore, '2026-11-24', '2026-11-24')).toBe(1);
  });

  test('rejections store nothing: in_future, after_became_active, no_change, created_in_error', ({ dailyStore }) => {
    const subject = activeSince(dailyStore, '2026-11-24');
    appendNow(dailyStore.store, subject, key(), [dated('2026-08-12')]);
    const before = dailyStore.snapshot();
    expect(appendNow(dailyStore.store, subject, key(), [dated('2026-12-04')])).toEqual(rejected('events[0].data.date', 'in_future'));
    expect(appendNow(dailyStore.store, subject, key(), [dated('2026-11-25')])).toEqual(rejected('events[0].data.date', 'after_became_active'));
    expect(appendNow(dailyStore.store, subject, key(), [dated('2026-08-12')])).toEqual(rejected('events[0].data.date', 'no_change'));
    expect(dailyStore.snapshot()).toEqual(before);
    expect(appendNow(dailyStore.store, subject, key(), [dated('2026-11-24')])).toMatchObject({ status: 'accepted' });
    appendNow(dailyStore.store, subject, key(), [{ type: 'created_in_error', data: { reason: 'duplicate' } }]);
    const marked = dailyStore.snapshot();
    expect(appendNow(dailyStore.store, subject, key(), [dated('2026-08-01')])).toEqual(rejected('subject.id', 'created_in_error'));
    expect(dailyStore.snapshot()).toEqual(marked);
  });

  test('an engagement created active and dated in the same write', ({ dailyStore }) => {
    const { store, clock } = dailyStore;
    clock.set(bogota('2026-12-03'));
    const org = idOf(createOrganization(store, 'Northwind Example Co', key()));
    const created = (date: string) =>
      store.append({
        subject: { kind: 'engagement' },
        version: 0,
        idempotencyKey: key(),
        events: [{ type: 'engagement_created', data: { organizationId: org, name: 'Past store', engagementType: 'scoped', stage: 'active' } }, dated(date)],
      });
    expect(created('2026-12-04')).toEqual(rejected('events[1].data.date', 'in_future'));
    expect(created('2025-03-01')).toMatchObject({ status: 'accepted' });
  });
});
