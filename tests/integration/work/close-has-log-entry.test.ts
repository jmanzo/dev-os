import { describe, expect } from 'vitest';
import { crmDomain } from '../../../src/core/crm/index.ts';
import type { Domain } from '../../../src/core/events/index.ts';
import { createEventStore, shippedEventTypes } from '../../../src/core/events/index.ts';
import { checkCloseHasLogEntry } from '../../support/close-has-log-entry.ts';
import { appendNow, createEngagement, createOrganization, idOf, test } from '../../support/crm-store.ts';

const withoutSummaryRule: Domain = {
  ...crmDomain,
  apply(write, db, firstSequence, now) {
    const result = crmDomain.apply(write, db, firstSequence, now);
    if ('ok' in result || result.reason !== 'invalid' || !['summary_required', 'reason_required'].includes(result.rule)) return result;
    return { ok: true, events: write.events };
  },
};

describe('every close and drop is followed by its log entry (SC-003)', () => {
  test('the check reports a lone close stored with the rule switched off', ({ tempDatabase }) => {
    const { db } = tempDatabase;
    const store = createEventStore({ db, registry: shippedEventTypes, logRejection: () => undefined, domain: withoutSummaryRule });
    const organizationId = idOf(createOrganization(store, 'Northwind Example Co', 'k-chle-org'));
    const engagement = { kind: 'engagement', id: idOf(createEngagement(store, { organizationId, name: 'Store rebuild' }, 'k-chle-eng')) } as const;
    const added = appendNow(store, engagement, 'k-chle-add', [{ type: 'task_added', data: { title: 'Send the proposal' } }]);
    const taskId = `tsk_${String(added.status === 'accepted' ? added.events[0]?.sequence : 0)}`;
    const closed = appendNow(store, engagement, 'k-chle-close', [{ type: 'task_closed', data: { taskId } }]);
    expect(closed).toMatchObject({ status: 'accepted' });
    expect(checkCloseHasLogEntry(db)).toEqual([closed.status === 'accepted' ? closed.events[0]?.sequence : -1]);
  });

  test('a close with its log entry passes', ({ crmStore }) => {
    const organizationId = idOf(createOrganization(crmStore.store, 'Northwind Example Co', 'k-chle-org-2'));
    const engagement = { kind: 'engagement', id: idOf(createEngagement(crmStore.store, { organizationId, name: 'Store rebuild' }, 'k-chle-eng-2')) } as const;
    const added = appendNow(crmStore.store, engagement, 'k-chle-add-2', [{ type: 'task_added', data: { title: 'Send the proposal' } }]);
    const taskId = `tsk_${String(added.status === 'accepted' ? added.events[0]?.sequence : 0)}`;
    appendNow(crmStore.store, engagement, 'k-chle-close-2', [
      { type: 'task_closed', data: { taskId } },
      { type: 'log_entry_added', data: { text: 'Done.', taskId } },
    ]);
    expect(checkCloseHasLogEntry(crmStore.db)).toEqual([]);
  });
});
