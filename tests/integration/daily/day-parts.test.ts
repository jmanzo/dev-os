import { describe, expect } from 'vitest';
import { bogota } from '../../support/clock.ts';
import { appendNow, test, versionNow } from '../../support/crm-store.ts';
import type { DailyStore } from '../../support/crm-store.ts';
import { addContactTo, addEngagement, addTask, call, makeWorld, nextKey, standupOf } from '../../support/daily-setup.ts';
import { acceptedAny, callIntent } from '../../support/intents.ts';
import type { Subject } from '../../../src/core/events/index.ts';

type Channel = { channelId: string; lastChecked?: string; checkedToday?: true };
type Parts = { doneToday?: { taskId: string }[]; dayList: { taskId: string; waitingOn?: { name: string } }[]; nextDue?: { taskId: string }[]; waitingTasks?: { count: number; engagements: string[] } };

const slack = [{ name: 'slack', value: '#cliente' }];

function channelsOf(store: DailyStore): Channel[] {
  return standupOf(store).engagements.flatMap((block) => ((block.channels ?? []) as { channels: Channel[] }[]).flatMap((group) => group.channels));
}

function markChecked(store: DailyStore, engagement: Subject): Parts & { unchecked?: unknown[] } {
  const channelIds = store.store.read(engagement).events.filter((event) => event.type === 'channel_added').map((event) => `chn_${String(event.sequence)}`);
  return acceptedAny(callIntent(store, 'mark_channel_checked', { idempotencyKey: nextKey(), checks: [{ subject: engagement, version: versionNow(store.store, engagement), channelIds }] })) as never;
}

describe('the parts next to the day list', () => {
  test('the standup returns Next due and the waiting summary in the shape of the contract', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Tienda Ejemplo', { stage: 'proposal' });
    const ana = addContactTo(world, engagement, 'Ana Example');
    const plain = addTask(world, engagement, { title: 'Revisar el tema', dueDate: '2026-12-05' });
    const waiting = addTask(world, engagement, { title: 'Recibir el logo', dueDate: '2026-12-04', deadline: true, estimate: 60, waitingOn: ana });
    const result = standupOf(dailyStore);
    expect(result.nextDue).toEqual([
      { taskId: waiting, engagementId: engagement.id, engagement: 'Tienda Ejemplo', title: 'Recibir el logo', dueDate: '2026-12-04', deadline: true, estimate: 60, waitingOn: { contactId: ana, name: 'Ana Example' } },
      { taskId: plain, engagementId: engagement.id, engagement: 'Tienda Ejemplo', title: 'Revisar el tema', dueDate: '2026-12-05' },
    ]);
    expect(result.waitingTasks).toEqual({ count: 1, engagements: ['Tienda Ejemplo'] });
  });

  test('an empty part is left out', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Tienda Ejemplo', { stage: 'active', channels: slack });
    for (const result of [standupOf(dailyStore), markChecked(dailyStore, engagement)]) {
      expect(result).not.toHaveProperty('nextDue');
      expect(result).not.toHaveProperty('waitingTasks');
    }
  });

  test('a task whose follow-up is due is on the day list with its contact, and not in the summary', ({ dailyStore }) => {
    dailyStore.clock.set(bogota('2026-11-20'));
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Tienda Ejemplo', { stage: 'active' });
    const ana = addContactTo(world, engagement, 'Ana Example');
    const taskId = addTask(world, engagement, { title: 'Recibir el logo', waitingOn: ana });
    expect(standupOf(dailyStore).waitingTasks).toEqual({ count: 1, engagements: ['Tienda Ejemplo'] });
    dailyStore.clock.set(bogota('2026-11-25'));
    const result = standupOf(dailyStore);
    expect(result.dayList).toMatchObject([{ taskId, waitingOn: { contactId: ana, name: 'Ana Example' } }]);
    expect(result).not.toHaveProperty('waitingTasks');
  });

  test('FR-009: a task added after the standup is in the parts mark_channel_checked returns', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Tienda Ejemplo', { stage: 'active', channels: slack });
    const ana = addContactTo(world, engagement, 'Ana Example');
    expect(standupOf(dailyStore)).not.toHaveProperty('nextDue');
    const taskId = addTask(world, engagement, { title: 'Recibir el logo', dueDate: '2026-12-01', waitingOn: ana });
    const result = markChecked(dailyStore, engagement);
    expect(result.nextDue).toMatchObject([{ taskId, waitingOn: { contactId: ana, name: 'Ana Example' } }]);
    expect(result.waitingTasks).toEqual({ count: 1, engagements: ['Tienda Ejemplo'] });
  });
});

describe('checkedToday is in the owner\'s time zone (FR-008)', () => {
  test.for(['09:00', '20:00'])('a channel checked at %s has it that day, and not the next morning', (time, { dailyStore }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Tienda Ejemplo', { stage: 'active', channels: slack });
    expect(channelsOf(dailyStore)[0]).not.toHaveProperty('checkedToday');
    dailyStore.clock.set(bogota('2026-11-25', time));
    expect(markChecked(dailyStore, engagement)).not.toHaveProperty('unchecked');
    expect(channelsOf(dailyStore)).toMatchObject([{ checkedToday: true }]);
    dailyStore.clock.set(bogota('2026-11-26', '08:00'));
    const [channel] = channelsOf(dailyStore);
    expect(channel).toHaveProperty('lastChecked');
    expect(channel).not.toHaveProperty('checkedToday');
  });
});

describe('doneToday (US2)', () => {
  test('tasks closed today in order, also in mark_channel_checked; not one closed yesterday at 20:00 nor a dropped one', ({ dailyStore }) => {
    dailyStore.clock.set(bogota('2026-11-24', '20:00'));
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Tienda Ejemplo', { stage: 'active', channels: slack });
    const [yesterday, first, second, dropped] = ['Ayer', 'Primera', 'Segunda', 'Descartada'].map((title) => addTask(world, engagement, { title, estimate: 30 }));
    acceptedAny(call(world, engagement, 'close_task', { taskId: yesterday, summary: 'Hecha.' }));
    dailyStore.clock.set(bogota('2026-11-25'));
    acceptedAny(call(world, engagement, 'close_task', { taskId: second, summary: 'Hecha.' }));
    dailyStore.clock.advance(60_000);
    acceptedAny(call(world, engagement, 'close_task', { taskId: first, summary: 'Hecha.' }));
    acceptedAny(call(world, engagement, 'drop_task', { taskId: dropped, reason: 'Ya no hace falta.' }));
    const expected = [
      { taskId: second, engagement: 'Tienda Ejemplo', title: 'Segunda', estimate: 30 },
      { taskId: first, engagement: 'Tienda Ejemplo', title: 'Primera', estimate: 30 },
    ];
    expect(standupOf(dailyStore).doneToday).toEqual(expected);
    expect(markChecked(dailyStore, engagement).doneToday).toEqual(expected);
  });

  test('a task whose close was voided is open again and not done', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Tienda Ejemplo', { stage: 'active' });
    const taskId = addTask(world, engagement, { title: 'Enviar cotización', dueDate: '2026-11-25' });
    acceptedAny(call(world, engagement, 'close_task', { taskId, summary: 'Hecha.' }));
    expect(standupOf(dailyStore)).toMatchObject({ dayList: [], doneToday: [{ taskId }] });
    const close = dailyStore.store.read(engagement).events.find((event) => event.type === 'task_closed');
    appendNow(dailyStore.store, engagement, nextKey(), [{ type: 'event_voided', data: { reason: 'wrong task' }, voids: close?.sequence }]);
    const result = standupOf(dailyStore);
    expect(result.dayList).toMatchObject([{ taskId }]);
    expect(result).not.toHaveProperty('doneToday');
  });

  test('an engagement closed today keeps its done tasks, and one created in error does not', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const finished = addEngagement(world, 'Proyecto Cerrado', { stage: 'active' });
    const mistaken = addEngagement(world, 'Por Error', { stage: 'active' });
    const taskId = addTask(world, finished, { title: 'Entregar' });
    const wrong = addTask(world, mistaken, { title: 'Error' });
    acceptedAny(call(world, finished, 'close_task', { taskId, summary: 'Hecha.' }));
    acceptedAny(call(world, mistaken, 'close_task', { taskId: wrong, summary: 'Hecha.' }));
    appendNow(dailyStore.store, finished, nextKey(), [{ type: 'engagement_closed', data: { closeReason: 'completed' } }]);
    appendNow(dailyStore.store, mistaken, nextKey(), [{ type: 'created_in_error', data: { reason: 'duplicate' } }]);
    const result = standupOf(dailyStore);
    expect(result.doneToday).toEqual([{ taskId, engagement: 'Proyecto Cerrado', title: 'Entregar' }]);
    expect(result.engagements).toEqual([]);
  });

  test('closedAt stays internal: read_subject and the brief do not show it', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Tienda Ejemplo', { stage: 'active' });
    addTask(world, engagement, { title: 'Abierta' });
    const taskId = addTask(world, engagement, { title: 'Cerrada' });
    acceptedAny(call(world, engagement, 'close_task', { taskId, summary: 'Hecha.' }));
    const reads = [callIntent(dailyStore, 'read_subject', { subject: engagement }), callIntent(dailyStore, 'engagement_brief', { engagementId: engagement.id })];
    for (const read of reads) {
      expect(read.status).toBe('ok');
      expect(JSON.stringify(read)).not.toContain('closedAt');
    }
  });
});
