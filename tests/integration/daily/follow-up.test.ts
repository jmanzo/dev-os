import { describe, expect } from 'vitest';
import { bogota } from '../../support/clock.ts';
import { test } from '../../support/crm-store.ts';
import { addContactTo, addEngagement, addTask, call, makeWorld, standupOf } from '../../support/daily-setup.ts';
import { acceptedAny } from '../../support/intents.ts';

function setUp(dailyStore: Parameters<typeof makeWorld>[0]) {
  dailyStore.clock.set(bogota('2026-11-20'));
  const world = makeWorld(dailyStore);
  const engagement = addEngagement(world, 'Cliente Activo', { stage: 'active' });
  const ana = addContactTo(world, engagement, 'Ana Example');
  const taskId = addTask(world, engagement, { title: 'Esperar cotización aprobada', waitingOn: ana });
  return { world, engagement, ana, taskId };
}

const listed = (dailyStore: Parameters<typeof makeWorld>[0]) => standupOf(dailyStore).dayList;

describe('a follow-up is due after 3 business days (US2)', () => {
  test('waiting since Friday: not listed on Tuesday, level 3 on Wednesday with followUpFrom', ({ dailyStore }) => {
    const { taskId } = setUp(dailyStore);
    dailyStore.clock.set(bogota('2026-11-24'));
    expect(listed(dailyStore)).toEqual([]);
    dailyStore.clock.set(bogota('2026-11-25'));
    expect(listed(dailyStore)).toMatchObject([{ taskId, level: 3, followUpFrom: '2026-11-20', waitingOn: { name: 'Ana Example' } }]);
  });

  test('US2-2: a log entry naming the task on Wednesday starts the clock again, due the following Monday', ({ dailyStore }) => {
    const { world, engagement, taskId } = setUp(dailyStore);
    dailyStore.clock.set(bogota('2026-11-25'));
    acceptedAny(call(world, engagement, 'add_log_entry', { text: 'Escribí a Ana para recordarle.', taskId }));
    expect(listed(dailyStore)).toEqual([]);
    dailyStore.clock.set(bogota('2026-11-27'));
    expect(listed(dailyStore)).toEqual([]);
    dailyStore.clock.set(bogota('2026-11-30'));
    expect(listed(dailyStore)).toMatchObject([{ taskId, level: 3, followUpFrom: '2026-11-25' }]);
  });

  test('US2-3: a log entry on the engagement with no taskId leaves the clock unchanged', ({ dailyStore }) => {
    const { world, engagement, taskId } = setUp(dailyStore);
    dailyStore.clock.set(bogota('2026-11-25'));
    acceptedAny(call(world, engagement, 'add_log_entry', { text: 'Nota general.' }));
    expect(listed(dailyStore)).toMatchObject([{ taskId, level: 3, followUpFrom: '2026-11-20' }]);
  });

  test('US2-4: voiding the log entry naming the task puts the clock back to the wait', ({ dailyStore }) => {
    const { world, engagement, taskId } = setUp(dailyStore);
    dailyStore.clock.set(bogota('2026-11-25'));
    const entry = acceptedAny(call(world, engagement, 'add_log_entry', { text: 'Escribí a Ana.', taskId })) as { events: { sequence: number }[] };
    expect(listed(dailyStore)).toEqual([]);
    const sequence = entry.events[0]?.sequence ?? 0;
    acceptedAny(call(world, engagement, 'add_log_entry', { text: 'x' }));
    const voided = dailyStore.store.append({
      subject: engagement,
      version: dailyStore.store.read(engagement).version,
      idempotencyKey: 'k-fu-void',
      events: [{ type: 'event_voided', data: { reason: 'mistake' }, voids: sequence }],
    });
    expect(voided.status).toBe('accepted');
    expect(listed(dailyStore)).toMatchObject([{ taskId, level: 3, followUpFrom: '2026-11-20' }]);
  });

  test('US2-5: setting waitingOn to another contact on Monday counts from that change', ({ dailyStore }) => {
    const { world, engagement, taskId } = setUp(dailyStore);
    const ben = addContactTo(world, engagement, 'Ben Example');
    dailyStore.clock.set(bogota('2026-11-23'));
    acceptedAny(call(world, engagement, 'change_task', { taskId, waitingOn: ben }));
    dailyStore.clock.set(bogota('2026-11-25'));
    expect(listed(dailyStore)).toEqual([]);
    dailyStore.clock.set(bogota('2026-11-26'));
    expect(listed(dailyStore)).toMatchObject([{ taskId, level: 3, followUpFrom: '2026-11-23', waitingOn: { name: 'Ben Example' } }]);
  });
});
