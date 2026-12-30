import { describe, expect } from 'vitest';
import { stateAt } from '../../../src/core/crm/lookups.ts';
import type { Subject } from '../../../src/core/events/index.ts';
import { appendNow, createContact, createEngagement, createOrganization, idOf, readState, test, versionNow } from '../../support/crm-store.ts';
import type { CrmStore } from '../../support/crm-store.ts';
import { accepted, callIntent } from '../../support/intents.ts';

const invalid = (field: string, rule: string) => ({ status: 'rejected', reason: 'invalid', field, rule });

function setUp(crmStore: CrmStore) {
  const { store } = crmStore;
  const organizationId = idOf(createOrganization(store, 'Northwind Example Co', 'k-tasks-org'));
  const ana = idOf(createContact(store, organizationId, 'Ana Example', 'k-tasks-ana'));
  const engagement: Subject = { kind: 'engagement', id: idOf(createEngagement(store, { organizationId, name: 'Store rebuild' }, 'k-tasks-eng')) };
  appendNow(store, engagement, 'k-tasks-link', [{ type: 'contact_linked', data: { contactId: ana, engagementRole: 'client' } }]);
  let counter = 0;
  const key = () => {
    counter += 1;
    return `k-tasks-${String(counter)}`;
  };
  const call = (name: string, input: Record<string, unknown>) =>
    callIntent(crmStore, name, { engagementId: engagement.id, version: versionNow(store, engagement), idempotencyKey: key(), ...input });
  const addTask = (input: Record<string, unknown> = {}) => {
    const result = accepted(call('add_task', { title: 'Send the proposal', ...input }));
    return (result as { taskId?: string }).taskId ?? '';
  };
  return { ana, engagement, call, addTask, key };
}

describe('add a task and complete it with a summary (US1)', () => {
  test('US1-1: add_task returns the task ID and the version, and the task is open', ({ crmStore }) => {
    const { engagement, call } = setUp(crmStore);
    const result = call('add_task', { title: 'Send the proposal', dueDate: '2026-11-23', deadline: true });
    expect(result).toMatchObject({ status: 'accepted', taskId: expect.stringMatching(/^tsk_\d+$/) as unknown, version: versionNow(crmStore.store, engagement) });
    const { taskId } = accepted(result) as { taskId: string };
    expect(readState(crmStore.db, engagement).state).toMatchObject({
      openTasks: [{ taskId, title: 'Send the proposal', dueDate: '2026-11-23', deadline: true, waitingOn: null, waitingSince: null, estimate: null }],
    });
  });

  test('US1-2: close_task with a summary stores the close and its log entry together', ({ crmStore }) => {
    const { engagement, call, addTask } = setUp(crmStore);
    const taskId = addTask();
    const result = accepted(call('close_task', { taskId, summary: 'Envié la propuesta.' }));
    expect(result.events.map((event) => event.type)).toEqual(['task_closed', 'log_entry_added']);
    expect(readState(crmStore.db, engagement).state).toMatchObject({ openTasks: [] });
    const [close, entry] = crmStore.store.read(engagement).events.slice(-2);
    expect(entry).toMatchObject({ type: 'log_entry_added', data: { text: 'Envié la propuesta.', taskId } });
    expect(entry?.storedAt).toBe(close?.storedAt);
    const keys = crmStore.db.prepare<[number, number], { idempotency_key: string }>('SELECT idempotency_key FROM event WHERE sequence IN (?, ?)').all(close?.sequence ?? 0, entry?.sequence ?? 0);
    expect(new Set(keys.map((row) => row.idempotency_key)).size).toBe(1);
  });

  test('US1-3: a close without a summary, or with spaces only, writes nothing', ({ crmStore }) => {
    const { call, addTask } = setUp(crmStore);
    const taskId = addTask();
    const before = crmStore.snapshot();
    expect(call('close_task', { taskId })).toEqual(invalid('summary', 'missing'));
    expect(call('close_task', { taskId, summary: '   ' })).toEqual(invalid('summary', 'empty'));
    expect(crmStore.snapshot()).toEqual(before);
  });

  test('US1-4: a close with a next task returns its ID, the version and the open tasks', ({ crmStore }) => {
    const { engagement, call, addTask } = setUp(crmStore);
    const taskId = addTask();
    const result = call('close_task', { taskId, summary: 'Envié la propuesta.', nextTask: { title: 'Follow up on the proposal', dueDate: '2026-11-24' } });
    const version = versionNow(crmStore.store, engagement);
    expect(result).toMatchObject({
      status: 'accepted',
      taskId: `tsk_${String(version)}`,
      version,
      openTasks: [{ taskId: `tsk_${String(version)}`, title: 'Follow up on the proposal', dueDate: '2026-11-24', deadline: false, waitingOn: null, waitingSince: null }],
    });
  });

  test('US1-5: an invalid next task rejects the whole close', ({ crmStore }) => {
    const { call, addTask } = setUp(crmStore);
    const taskId = addTask();
    const before = crmStore.snapshot();
    expect(call('close_task', { taskId, summary: 'Envié la propuesta.', nextTask: { title: 'a'.repeat(121) } })).toEqual(invalid('nextTask.title', 'too_long: 120'));
    expect(crmStore.snapshot()).toEqual(before);
  });

  test('US1-6: drop_task needs a reason, written as its log entry', ({ crmStore }) => {
    const { engagement, call, addTask } = setUp(crmStore);
    const taskId = addTask();
    expect(call('drop_task', { taskId })).toEqual(invalid('reason', 'missing'));
    expect(accepted(call('drop_task', { taskId, reason: 'The client cancelled it.' })).events).toMatchObject([
      { type: 'task_dropped', data: { taskId } },
      { type: 'log_entry_added', data: { text: 'The client cancelled it.', taskId } },
    ]);
    expect(readState(crmStore.db, engagement).state).toMatchObject({ openTasks: [] });
  });

  test('US1-7: a closed or dropped task cannot be changed, closed or dropped', ({ crmStore }) => {
    const { call, addTask } = setUp(crmStore);
    const closed = addTask();
    const dropped = addTask();
    accepted(call('close_task', { taskId: closed, summary: 'Done.' }));
    accepted(call('drop_task', { taskId: dropped, reason: 'Not needed.' }));
    for (const taskId of [closed, dropped]) {
      expect(call('change_task', { taskId, title: 'Other' })).toEqual(invalid('taskId', 'not_open'));
      expect(call('close_task', { taskId, summary: 'Again.' })).toEqual(invalid('taskId', 'not_open'));
      expect(call('drop_task', { taskId, reason: 'Again.' })).toEqual(invalid('taskId', 'not_open'));
    }
  });

  test('US1-8: a due date is changed and removed by events; the row stays', ({ crmStore }) => {
    const { engagement, call, addTask } = setUp(crmStore);
    const taskId = addTask({ dueDate: '2026-11-23' });
    const row = crmStore.db.prepare('SELECT * FROM task').all();
    accepted(call('change_task', { taskId, dueDate: '2026-12-01' }));
    expect(readState(crmStore.db, engagement).state).toMatchObject({ openTasks: [{ taskId, dueDate: '2026-12-01' }] });
    accepted(call('change_task', { taskId, dueDate: null }));
    expect(readState(crmStore.db, engagement).state).toMatchObject({ openTasks: [{ taskId, dueDate: null }] });
    expect(crmStore.db.prepare('SELECT * FROM task').all()).toEqual(row);
  });
});

describe('edge cases', () => {
  test('a past due date is accepted, an impossible one is wrong_kind', ({ crmStore }) => {
    const { call } = setUp(crmStore);
    expect(call('add_task', { title: 'Late', dueDate: '2020-01-02' })).toMatchObject({ status: 'accepted' });
    expect(call('add_task', { title: 'Never', dueDate: '2026-02-30' })).toEqual(invalid('dueDate', 'wrong_kind'));
  });

  test('change_task with nothing to change is empty_change, with the same title no_change', ({ crmStore }) => {
    const { call, addTask } = setUp(crmStore);
    const taskId = addTask();
    expect(call('change_task', { taskId })).toEqual(invalid('input', 'empty_change'));
    expect(call('change_task', { taskId, title: 'Send the proposal' })).toEqual(invalid('input', 'no_change'));
  });

  test('an engagement created in error and an unknown task', ({ crmStore }) => {
    const { engagement, call, addTask } = setUp(crmStore);
    const taskId = addTask();
    expect(call('close_task', { taskId: 'tsk_999', summary: 'Done.' })).toEqual(invalid('taskId', 'task_not_found'));
    appendNow(crmStore.store, engagement, 'k-tasks-mark', [{ type: 'created_in_error', data: { reason: 'duplicate' } }]);
    expect(call('close_task', { taskId, summary: 'Done.' })).toEqual(invalid('engagementId', 'created_in_error'));
  });
});

describe('the same rules hold through append_events', () => {
  test('a close or drop without its log entry, and a log entry naming no task', ({ crmStore }) => {
    const { engagement, addTask } = setUp(crmStore);
    const taskId = addTask();
    const other = addTask({ title: 'Other' });
    const send = (events: { type: string; data: Record<string, unknown> }[]) => appendNow(crmStore.store, engagement, `k-tasks-ae-${String(events.length)}-${events[0]?.type ?? ''}`, events);
    expect(send([{ type: 'task_closed', data: { taskId } }])).toEqual(invalid('events[0]', 'summary_required'));
    expect(
      send([
        { type: 'task_closed', data: { taskId } },
        { type: 'log_entry_added', data: { text: 'Done.', taskId: other } },
      ]),
    ).toEqual(invalid('events[0]', 'summary_required'));
    expect(send([{ type: 'task_dropped', data: { taskId } }])).toEqual(invalid('events[0]', 'reason_required'));
    expect(appendNow(crmStore.store, engagement, 'k-tasks-ae-log', [{ type: 'log_entry_added', data: { text: 'Note.', taskId: 'tsk_999' } }])).toEqual(
      invalid('events[0].data.taskId', 'task_not_found'),
    );
  });

  test('a task added in a write is visible to later events of that write', ({ crmStore }) => {
    const { engagement } = setUp(crmStore);
    const first = versionNow(crmStore.store, engagement) + 1;
    expect(
      appendNow(crmStore.store, engagement, 'k-tasks-same-write', [
        { type: 'task_added', data: { title: 'Quick fix' } },
        { type: 'task_closed', data: { taskId: `tsk_${String(first)}` } },
        { type: 'log_entry_added', data: { text: 'Fixed.', taskId: `tsk_${String(first)}` } },
      ]),
    ).toMatchObject({ status: 'accepted' });
  });
});

describe('voids', () => {
  test('task_added cannot be voided; a voided close reopens; a voided log entry leaves it closed', ({ crmStore }) => {
    const { engagement, call, addTask } = setUp(crmStore);
    const taskId = addTask();
    const added = Number(taskId.slice(4));
    const voidOf = (sequence: number, key: string) => appendNow(crmStore.store, engagement, key, [{ type: 'event_voided', data: { reason: 'mistake' }, voids: sequence }]);
    expect(voidOf(added, 'k-tasks-void-1')).toEqual(invalid('events[0].voids', 'creation_not_voidable'));
    const [close, entry] = accepted(call('close_task', { taskId, summary: 'Done.' })).events;
    expect(voidOf(entry?.sequence ?? 0, 'k-tasks-void-2')).toMatchObject({ status: 'accepted' });
    expect(readState(crmStore.db, engagement).state).toMatchObject({ openTasks: [] });
    expect(voidOf(close?.sequence ?? 0, 'k-tasks-void-3')).toMatchObject({ status: 'accepted' });
    expect(readState(crmStore.db, engagement).state).toMatchObject({ openTasks: [{ taskId }] });
  });
});

describe('stateAt folds only the events up to a version (R3)', () => {
  test('a later task and a later void do not show at the earlier version', ({ crmStore }) => {
    const { engagement, call, addTask } = setUp(crmStore);
    const taskId = addTask();
    const closed = accepted(call('close_task', { taskId, summary: 'Done.' }));
    addTask({ title: 'Later task' });
    const at = stateAt(crmStore.db, 'engagement', engagement.id, closed.version);
    expect(at?.kind === 'engagement' && at.state.tasks.map((task: { taskId: string; status: string }) => [task.taskId, task.status])).toEqual([[taskId, 'closed']]);
    appendNow(crmStore.store, engagement, 'k-tasks-late-void', [{ type: 'event_voided', data: { reason: 'mistake' }, voids: closed.events[0]?.sequence ?? 0 }]);
    const still = stateAt(crmStore.db, 'engagement', engagement.id, closed.version);
    expect(still?.kind === 'engagement' && still.state.tasks[0]?.status).toBe('closed');
  });
});
