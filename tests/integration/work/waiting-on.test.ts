import { describe, expect } from 'vitest';
import type { Subject } from '../../../src/core/events/index.ts';
import { appendNow, createContact, createEngagement, createOrganization, idOf, readState, test, versionNow } from '../../support/crm-store.ts';
import type { CrmStore } from '../../support/crm-store.ts';
import { accepted, callIntent } from '../../support/intents.ts';

const invalid = (field: string, rule: string, extra: Record<string, unknown> = {}) => ({ status: 'rejected', reason: 'invalid', field, rule, ...extra });

function setUp(crmStore: CrmStore) {
  const { store } = crmStore;
  const organizationId = idOf(createOrganization(store, 'Northwind Example Co', 'k-wait-org'));
  const contact = (name: string) => idOf(createContact(store, organizationId, name, `k-wait-${name.split(" ")[0] ?? name}`));
  const ana = contact('Ana Example');
  const ben = contact('Ben Example');
  const cy = contact('Cy Example');
  const dee = contact('Dee Example');
  const engagement: Subject = { kind: 'engagement', id: idOf(createEngagement(store, { organizationId, name: 'Store rebuild' }, 'k-wait-eng')) };
  appendNow(store, engagement, 'k-wait-links', [
    { type: 'contact_linked', data: { contactId: ana, engagementRole: 'client' } },
    { type: 'contact_linked', data: { contactId: ben, engagementRole: 'collaborator' } },
    { type: 'contact_linked', data: { contactId: cy, engagementRole: 'third_party' } },
  ]);
  let counter = 0;
  const call = (name: string, input: Record<string, unknown>) => {
    counter += 1;
    return callIntent(crmStore, name, { engagementId: engagement.id, version: versionNow(store, engagement), idempotencyKey: `k-wait-${String(counter)}`, ...input });
  };
  const addTask = (input: Record<string, unknown> = {}) => (accepted(call('add_task', { title: 'Get the logo', ...input })) as { taskId?: string }).taskId ?? '';
  const send = (subject: Subject, events: { type: string; data: Record<string, unknown>; voids?: number }[]) => {
    counter += 1;
    return appendNow(store, subject, `k-wait-ae-${String(counter)}`, events);
  };
  return { ana, ben, cy, dee, engagement, call, addTask, send };
}

describe('know who blocks each task (US2)', () => {
  test('US2-1: a task waits on a contact of any role, with the time the wait started', ({ crmStore }) => {
    const { ana, ben, cy, engagement, call, addTask } = setUp(crmStore);
    for (const contactId of [ana, ben, cy]) {
      const taskId = addTask({ waitingOn: contactId });
      const added = crmStore.store.read(engagement).events.at(-1);
      const open = (readState(crmStore.db, engagement).state as { openTasks: { taskId: string }[] }).openTasks.find((task) => task.taskId === taskId);
      expect(open).toMatchObject({ waitingOn: { contactId }, waitingSince: added?.storedAt });
    }
    const taskId = addTask();
    accepted(call('change_task', { taskId, waitingOn: ben }));
    const changed = crmStore.store.read(engagement).events.at(-1);
    expect((readState(crmStore.db, engagement).state as { openTasks: { taskId: string }[] }).openTasks.find((task) => task.taskId === taskId)).toMatchObject({
      waitingOn: { contactId: ben, name: 'Ben Example' },
      waitingSince: changed?.storedAt,
    });
  });

  test('US2-2: an unlinked contact is not_linked; one created in error is created_in_error first', ({ crmStore }) => {
    const { dee, call, send } = setUp(crmStore);
    expect(call('add_task', { title: 'T', waitingOn: dee })).toEqual(invalid('waitingOn', 'not_linked'));
    send({ kind: 'contact', id: dee }, [{ type: 'created_in_error', data: { reason: 'duplicate' } }]);
    expect(call('add_task', { title: 'T', waitingOn: dee })).toEqual(invalid('waitingOn', 'created_in_error'));
  });

  test('US2-3: waiting on no one clears the wait and its time', ({ crmStore }) => {
    const { ana, engagement, call, addTask } = setUp(crmStore);
    const taskId = addTask({ waitingOn: ana });
    accepted(call('change_task', { taskId, waitingOn: null }));
    expect(readState(crmStore.db, engagement).state).toMatchObject({ openTasks: [{ taskId, waitingOn: null, waitingSince: null }] });
  });

  test('US2-4 and US2-6: an unlink is refused while an open task waits, and accepted once it is closed', ({ crmStore }) => {
    const { ana, engagement, call, addTask, send } = setUp(crmStore);
    const second = addTask({ waitingOn: ana });
    const first = addTask({ waitingOn: ana });
    const before = crmStore.snapshot();
    expect(send(engagement, [{ type: 'contact_unlinked', data: { contactId: ana } }])).toEqual(
      invalid('events[0].data.contactId', 'is_waiting_on', { remaining: [second, first].sort() }),
    );
    expect(crmStore.snapshot()).toEqual(before);
    accepted(call('close_task', { taskId: first, summary: 'Got it.' }));
    accepted(call('drop_task', { taskId: second, reason: 'Not needed.' }));
    expect(send(engagement, [{ type: 'contact_unlinked', data: { contactId: ana } }])).toMatchObject({ status: 'accepted' });
  });

  test('US2-5: the engagement-level events are refused', ({ crmStore }) => {
    const { ana, engagement, send } = setUp(crmStore);
    expect(send(engagement, [{ type: 'waiting_on_set', data: { contactId: ana } }])).toEqual(invalid('events[0].type', 'use_change_task'));
    expect(send(engagement, [{ type: 'waiting_on_cleared', data: {} }])).toEqual(invalid('events[0].type', 'use_change_task'));
  });

  test('a next task waiting on an unlinked contact fails the whole close', ({ crmStore }) => {
    const { dee, call, addTask } = setUp(crmStore);
    const taskId = addTask();
    const before = crmStore.snapshot();
    expect(call('close_task', { taskId, summary: 'Done.', nextTask: { title: 'Next', waitingOn: dee } })).toEqual(invalid('nextTask.waitingOn', 'not_linked'));
    expect(crmStore.snapshot()).toEqual(before);
  });

  test('a contact an open task waits on cannot be marked created in error', ({ crmStore }) => {
    const { ana, addTask, send } = setUp(crmStore);
    addTask({ waitingOn: ana });
    expect(send({ kind: 'contact', id: ana }, [{ type: 'created_in_error', data: { reason: 'duplicate' } }])).toMatchObject(invalid('subject.id', 'is_linked'));
  });

  test('a void that unlinks a waited-on contact is waiting_on_not_linked', ({ crmStore }) => {
    const { dee, engagement, addTask, send } = setUp(crmStore);
    const linked = send(engagement, [{ type: 'contact_linked', data: { contactId: dee, engagementRole: 'client' } }]);
    addTask({ waitingOn: dee });
    const sequence = linked.status === 'accepted' ? (linked.events[0]?.sequence ?? 0) : 0;
    expect(send(engagement, [{ type: 'event_voided', data: { reason: 'mistake' }, voids: sequence }])).toEqual(invalid('events[0].voids', 'waiting_on_not_linked'));
  });
});
