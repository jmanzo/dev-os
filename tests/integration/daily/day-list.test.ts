import { describe, expect } from 'vitest';
import { appendNow, test, versionNow } from '../../support/crm-store.ts';
import { addContactTo, addEngagement, addTask, call, makeWorld, nextKey, setStage, standupOf } from '../../support/daily-setup.ts';
import { callIntent } from '../../support/intents.ts';
import { acceptedAny } from '../../support/intents.ts';

const eventCount = (db: { prepare(sql: string): { get(): unknown } }) => (db.prepare('SELECT COUNT(*) AS count FROM event').get() as { count: number }).count;

describe('the standup returns the day list (US1)', () => {
  test('levels, exclusions and order on a fixed Wednesday, and the total', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const client = addEngagement(world, 'Cliente Activo', { stage: 'active' });
    const prospect = addEngagement(world, 'Prospecto Contactado', { stage: 'contacted' });
    const closed = addEngagement(world, 'Cerrado', { stage: 'contacted' });
    const mistaken = addEngagement(world, 'Por Error');
    const ana = addContactTo(world, client, 'Ana Example');

    const deadlineToday = addTask(world, client, { title: 'Enviar cotización revisada', dueDate: '2026-11-25', deadline: true, estimate: 30 });
    const overdueDeadline = addTask(world, client, { title: 'Firmar contrato', dueDate: '2026-11-20', deadline: true, estimate: 15 });
    const clientToday = addTask(world, client, { title: 'Preparar demo', dueDate: '2026-11-25', estimate: 60 });
    const prospectToday = addTask(world, prospect, { title: 'Llamar al prospecto', dueDate: '2026-11-25' });
    const soon = addTask(world, client, { title: 'Entregar informe', dueDate: '2026-11-26', deadline: true, estimate: 45 });
    addTask(world, client, { title: 'Sin fecha' });
    addTask(world, client, { title: 'Dentro de diez días', dueDate: '2026-12-05', deadline: true });
    addTask(world, client, { title: 'Esperando', dueDate: '2026-11-25', waitingOn: ana });
    const closedTask = addTask(world, closed, { title: 'Ya cerrado', dueDate: '2026-11-25' });
    const mistakenTask = addTask(world, mistaken, { title: 'Error', dueDate: '2026-11-25' });
    appendNow(dailyStore.store, closed, nextKey(), [{ type: 'engagement_closed', data: { closeReason: 'lost' } }]);
    appendNow(dailyStore.store, mistaken, nextKey(), [{ type: 'created_in_error', data: { reason: 'duplicate' } }]);

    const result = standupOf(dailyStore);
    expect(result.today).toBe('2026-11-25');
    const ids = result.dayList.map((entry) => entry.taskId);
    expect(ids).toEqual([overdueDeadline, deadlineToday, clientToday, soon, prospectToday]);
    expect(result.dayList.map((entry) => entry.level)).toEqual([1, 1, 2, 4, 5]);
    expect(ids).not.toContain(closedTask);
    expect(ids).not.toContain(mistakenTask);
    expect(result).toMatchObject({ total: { estimate: 150, withoutEstimate: 1 } });
    expect(result.dayList[1]).toMatchObject({ engagementId: client.id, engagement: 'Cliente Activo', title: 'Enviar cotización revisada', estimate: 30, deadline: true });
  });

  test('a paused engagement never active moves from level 5 to 2 once it has a contract date (R10)', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const past = addEngagement(world, 'Cliente Pasado', { stage: 'paused' });
    const taskId = addTask(world, past, { title: 'Revisar factura', dueDate: '2026-11-25' });
    expect(standupOf(dailyStore).dayList).toMatchObject([{ taskId, level: 5 }]);
    appendNow(dailyStore.store, past, nextKey(), [{ type: 'contract_date_set', data: { date: '2026-05-10' } }]);
    expect(standupOf(dailyStore).dayList).toMatchObject([{ taskId, level: 2 }]);
  });

  test('a task added with a past due date is listed at once', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const client = addEngagement(world, 'Cliente Activo', { stage: 'active' });
    const taskId = addTask(world, client, { title: 'Atrasada', dueDate: '2026-11-10' });
    expect(standupOf(dailyStore).dayList.map((entry) => entry.taskId)).toEqual([taskId]);
  });

  test('a task due today on a waiting or paused engagement is level 2 if it was ever active, and 5 if not', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const wasActive = addEngagement(world, 'Fue Activo', { stage: 'contacted' });
    setStage(world, wasActive, 'active');
    setStage(world, wasActive, 'waiting');
    const never = addEngagement(world, 'Nunca Activo', { stage: 'contacted' });
    setStage(world, never, 'paused');
    const a = addTask(world, wasActive, { title: 'A', dueDate: '2026-11-25' });
    const b = addTask(world, never, { title: 'B', dueDate: '2026-11-25' });
    const levels = Object.fromEntries(standupOf(dailyStore).dayList.map((entry) => [entry.taskId, entry.level]));
    expect(levels).toEqual({ [a]: 2, [b]: 5 });
  });

  test('an engagement created directly at active has a contract', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const direct = addEngagement(world, 'Directo', { stage: 'active' });
    const taskId = addTask(world, direct, { title: 'Hoy', dueDate: '2026-11-25' });
    expect(standupOf(dailyStore).dayList).toMatchObject([{ taskId, level: 2 }]);
  });

  test('voiding the only stage change to active removes the contract, and the task moves from level 2 to 5', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Cambia', { stage: 'contacted' });
    setStage(world, engagement, 'active');
    setStage(world, engagement, 'paused');
    setStage(world, engagement, 'active');
    const taskId = addTask(world, engagement, { title: 'Hoy', dueDate: '2026-11-25' });
    expect(standupOf(dailyStore).dayList).toMatchObject([{ taskId, level: 2 }]);
    const events = dailyStore.store.read(engagement).events.filter((event) => event.type === 'stage_changed' && event.data.stage === 'active');
    for (const event of events) {
      appendNow(dailyStore.store, engagement, nextKey(), [{ type: 'event_voided', data: { reason: 'no contract' }, voids: event.sequence }]);
    }
    expect(standupOf(dailyStore).dayList).toMatchObject([{ taskId, level: 5 }]);
  });

  test('with no task to list, dayList is [] and total is absent, but engagements and procedure are returned', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    addEngagement(world, 'Sin Tareas', { stage: 'active' });
    const result = standupOf(dailyStore);
    expect(result.dayList).toEqual([]);
    expect(result).not.toHaveProperty('total');
    expect(result).toHaveProperty('engagements');
    expect(result).toHaveProperty('procedure');
  });

  test('a date input is not_defined', ({ dailyStore }) => {
    expect(callIntent(dailyStore, 'standup', { date: '2026-11-25' })).toEqual({ status: 'rejected', reason: 'invalid', field: 'date', rule: 'not_defined' });
  });

  test('the read writes no event (FR-026)', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const client = addEngagement(world, 'Cliente Activo', { stage: 'active' });
    addTask(world, client, { title: 'Hoy', dueDate: '2026-11-25' });
    const before = eventCount(dailyStore.db);
    standupOf(dailyStore);
    standupOf(dailyStore);
    expect(eventCount(dailyStore.db)).toBe(before);
    expect(acceptedAny(call(world, client, 'add_task', { title: 'Otra' })).status).toBe('accepted');
    expect(versionNow(dailyStore.store, client)).toBeGreaterThan(0);
  });
});
