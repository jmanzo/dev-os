import { describe, expect } from 'vitest';
import { bogota } from '../../support/clock.ts';
import { test } from '../../support/crm-store.ts';
import { addEngagement, addTask, call, makeWorld, standupOf } from '../../support/daily-setup.ts';
import { acceptedAny, callIntent } from '../../support/intents.ts';

describe('alerts computed on each read (US6, SC-003)', () => {
  test('one engagement per rule and one that triggers none', ({ dailyStore }) => {
    dailyStore.clock.set(bogota('2026-11-18'));
    const world = makeWorld(dailyStore);
    const stale = addEngagement(world, 'Sin Registro Reciente', { stage: 'active', channels: [{ name: 'slack', value: '#stale' }] });
    const quiet = addEngagement(world, 'Sin Tareas', { stage: 'active' });
    const fine = addEngagement(world, 'Todo Bien', { stage: 'active', channels: [{ name: 'slack', value: '#fine' }] });
    const paused = addEngagement(world, 'Pausado Sin Tareas', { stage: 'paused' });
    const proposal = addEngagement(world, 'Propuesta Sin Registro', { stage: 'proposal' });
    addTask(world, stale, { title: 'Tarea', dueDate: '2026-12-20' });
    addTask(world, fine, { title: 'Tarea', dueDate: '2026-12-20' });
    addTask(world, proposal, { title: 'Tarea', dueDate: '2026-12-20' });
    acceptedAny(call(world, stale, 'add_log_entry', { text: 'Reunión con el cliente.' }));
    dailyStore.clock.set(bogota('2026-11-24'));
    const fineChannel = dailyStore.store.read(fine).events.find((event) => event.type === 'channel_added');
    acceptedAny(
      callIntent(dailyStore, 'mark_channel_checked', {
        idempotencyKey: 'k-al-1',
        checks: [{ subject: fine, version: dailyStore.store.read(fine).version, channelIds: [`chn_${String(fineChannel?.sequence)}`] }],
      }),
    );
    acceptedAny(call(world, fine, 'add_log_entry', { text: 'Todo en orden.' }));
    acceptedAny(call(world, quiet, 'add_log_entry', { text: 'Sin tareas pendientes.' }));
    dailyStore.clock.set(bogota('2026-11-25'));
    const staleChannel = dailyStore.store.read(stale).events.find((event) => event.type === 'channel_added');
    const alerts = standupOf(dailyStore).alerts;
    expect(alerts).toEqual([
      { kind: 'no_log_entry', id: stale.id },
      { kind: 'no_open_task', id: quiet.id },
      { kind: 'channel_not_checked', id: `chn_${String(staleChannel?.sequence)}` },
    ]);
    expect(JSON.stringify(alerts)).not.toContain(fine.id);
    expect(JSON.stringify(alerts)).not.toContain(paused.id);
    expect(JSON.stringify(alerts)).not.toContain(proposal.id);
  });

  test('a standup with no finding has no alerts field', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Todo Bien', { stage: 'active' });
    addTask(world, engagement, { title: 'Tarea', dueDate: '2026-12-20' });
    acceptedAny(call(world, engagement, 'add_log_entry', { text: 'Hoy.' }));
    expect(standupOf(dailyStore)).not.toHaveProperty('alerts');
  });
});
