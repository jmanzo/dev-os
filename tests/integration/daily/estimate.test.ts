import { describe, expect } from 'vitest';
import type { Subject } from '../../../src/core/events/index.ts';
import { appendNow, createEngagement, createOrganization, idOf, readState, snapshotOf, test, versionNow } from '../../support/crm-store.ts';
import type { CrmStore } from '../../support/crm-store.ts';
import { acceptedAny as accepted, callIntent } from '../../support/intents.ts';

function engagementOf(crmStore: CrmStore): Subject {
  const organizationId = idOf(createOrganization(crmStore.store, 'Northwind Example Co', 'k-est-org'));
  return { kind: 'engagement', id: idOf(createEngagement(crmStore.store, { organizationId, name: 'Tienda Ejemplo' }, 'k-est-eng')) };
}

describe('append_events: the estimate is 5 to 480 (FR-009, SC-004)', () => {
  test('5 and 480 are accepted and stored', ({ crmStore }) => {
    const engagement = engagementOf(crmStore);
    for (const [index, estimate] of [5, 480].entries()) {
      const result = appendNow(crmStore.store, engagement, `k-est-ok-${String(index)}`, [{ type: 'task_added', data: { title: `Tarea ${String(estimate)}`, estimate } }]);
      expect(result.status).toBe('accepted');
    }
    const rows = crmStore.db.prepare<[], { estimate: number | null }>('SELECT estimate FROM task ORDER BY created_by').all();
    expect(rows.map((row) => row.estimate)).toEqual([5, 480]);
  });

  test('4, 481, 30.5 and "30" are rejected and nothing is stored', ({ crmStore }) => {
    const engagement = engagementOf(crmStore);
    const before = snapshotOf(crmStore.db);
    for (const [index, estimate] of ([4, 481, 30.5, '30'] as unknown[]).entries()) {
      const result = crmStore.store.append({
        subject: engagement,
        version: versionNow(crmStore.store, engagement),
        idempotencyKey: `k-est-bad-${String(index)}`,
        events: [{ type: 'task_added', data: { title: 'Tarea', estimate } }],
      });
      expect(result).toEqual({ status: 'rejected', reason: 'invalid', field: 'events[0].data.estimate', rule: 'out_of_range: 5-480' });
    }
    expect(snapshotOf(crmStore.db)).toEqual(before);
  });

  test('task_changed with estimate null is accepted', ({ crmStore }) => {
    const engagement = engagementOf(crmStore);
    const added = appendNow(crmStore.store, engagement, 'k-est-add', [{ type: 'task_added', data: { title: 'Tarea', estimate: 30 } }]);
    if (added.status !== 'accepted') throw new Error('expected accepted');
    const taskId = `tsk_${String(added.events[0]?.sequence)}`;
    expect(appendNow(crmStore.store, engagement, 'k-est-clear', [{ type: 'task_changed', data: { taskId, estimate: null } }]).status).toBe('accepted');
  });
});

describe('the intent tools take an estimate (US3)', () => {
  function setUp(crmStore: CrmStore) {
    const engagement = engagementOf(crmStore);
    const call = (name: string, input: Record<string, unknown>) =>
      callIntent(crmStore, name, { engagementId: engagement.id, version: versionNow(crmStore.store, engagement), idempotencyKey: `k-est-i-${String(Math.random())}`, ...input });
    return { engagement, call };
  }

  test('add_task stores 5 and 480, and read_subject shows each', ({ crmStore }) => {
    const { engagement, call } = setUp(crmStore);
    accepted(call('add_task', { title: 'Uno', estimate: 5 }));
    accepted(call('add_task', { title: 'Dos', estimate: 480 }));
    expect(readState(crmStore.db, engagement).state).toMatchObject({ openTasks: [{ estimate: 5 }, { estimate: 480 }] });
  });

  test('add_task rejects 4, 481, 30.5 and "30" with the field and the range, and stores nothing', ({ crmStore }) => {
    const { call } = setUp(crmStore);
    const before = snapshotOf(crmStore.db);
    for (const estimate of [4, 481, 30.5, '30']) {
      expect(call('add_task', { title: 'Tarea', estimate })).toEqual({ status: 'rejected', reason: 'invalid', field: 'estimate', rule: 'out_of_range: 5-480' });
    }
    expect(snapshotOf(crmStore.db)).toEqual(before);
  });

  test('close_task rejects a next task with estimate 481 and leaves the task open, and accepts 60', ({ crmStore }) => {
    const { engagement, call } = setUp(crmStore);
    const { taskId } = accepted(call('add_task', { title: 'Tarea' })) as { taskId: string };
    expect(call('close_task', { taskId, summary: 'Hecho.', nextTask: { title: 'Siguiente', estimate: 481 } })).toEqual({
      status: 'rejected',
      reason: 'invalid',
      field: 'nextTask.estimate',
      rule: 'out_of_range: 5-480',
    });
    expect(readState(crmStore.db, engagement).state).toMatchObject({ openTasks: [{ taskId }] });
    accepted(call('close_task', { taskId, summary: 'Hecho.', nextTask: { title: 'Siguiente', estimate: 60 } }));
    expect(readState(crmStore.db, engagement).state).toMatchObject({ openTasks: [{ title: 'Siguiente', estimate: 60 }] });
  });

  test('closing a task with no estimate is accepted and stores no time spent', ({ crmStore }) => {
    const { call } = setUp(crmStore);
    const { taskId } = accepted(call('add_task', { title: 'Tarea' })) as { taskId: string };
    const closed = accepted(call('close_task', { taskId, summary: 'Hecho.' }));
    expect(JSON.stringify(closed.events)).not.toMatch(/spent|elapsed/);
  });

  test('change_task: a change, no_change on the same value, null clears, null again is no_change', ({ crmStore }) => {
    const { engagement, call } = setUp(crmStore);
    const { taskId } = accepted(call('add_task', { title: 'Tarea' })) as { taskId: string };
    accepted(call('change_task', { taskId, estimate: 45 }));
    expect(call('change_task', { taskId, estimate: 45 })).toEqual({ status: 'rejected', reason: 'invalid', field: 'input', rule: 'no_change' });
    accepted(call('change_task', { taskId, estimate: null }));
    expect(readState(crmStore.db, engagement).state).toMatchObject({ openTasks: [{ taskId, estimate: null }] });
    expect(call('change_task', { taskId, estimate: null })).toEqual({ status: 'rejected', reason: 'invalid', field: 'input', rule: 'no_change' });
  });
});
