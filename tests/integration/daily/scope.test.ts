import { describe, expect } from 'vitest';
import { appendNow, test } from '../../support/crm-store.ts';
import { addContactTo, addEngagement, addTask, call, makeWorld, nextKey, standupOf } from '../../support/daily-setup.ts';
import { acceptedAny } from '../../support/intents.ts';

describe('the standup returns only what is current (US4)', () => {
  test('US4-4: 30 log entries, two voided with the newest voided: only the newest not voided is returned, and no other text', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Cliente Activo', { stage: 'active' });
    const sequences: number[] = [];
    for (let n = 1; n <= 30; n += 1) {
      const result = acceptedAny(call(world, engagement, 'add_log_entry', { text: `Entrada número ${String(n).padStart(2, '0')} con acentos ñ` })) as { events: { sequence: number }[] };
      sequences.push(result.events[0]?.sequence ?? 0);
    }
    for (const index of [29, 4]) {
      appendNow(dailyStore.store, engagement, nextKey('k-void'), [{ type: 'event_voided', data: { reason: 'wrong' }, voids: sequences[index] ?? 0 }]);
    }
    const result = standupOf(dailyStore);
    const text = JSON.stringify(result);
    const block = result.engagements[0] as { latestLogEntry: { text: string } };
    expect(block.latestLogEntry.text).toBe('Entrada número 29 con acentos ñ');
    expect(text.match(/Entrada número/g)).toHaveLength(1);
  });

  test('US4-5: a closed engagement and one created in error appear nowhere in the result', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const open = addEngagement(world, 'Abierto Visible', { stage: 'active', channels: [{ name: 'slack', value: '#abierto' }] });
    const closed = addEngagement(world, 'Cerrado Oculto', { stage: 'active', channels: [{ name: 'slack', value: '#cerrado' }] });
    const mistaken = addEngagement(world, 'Error Oculto', { stage: 'active', channels: [{ name: 'slack', value: '#error' }] });
    addTask(world, open, { title: 'Tarea visible', dueDate: '2026-11-25' });
    addTask(world, closed, { title: 'Tarea cerrada', dueDate: '2026-11-25' });
    addTask(world, mistaken, { title: 'Tarea con error', dueDate: '2026-11-25' });
    appendNow(dailyStore.store, closed, nextKey(), [{ type: 'engagement_closed', data: { closeReason: 'lost' } }]);
    appendNow(dailyStore.store, mistaken, nextKey(), [{ type: 'created_in_error', data: { reason: 'duplicate' } }]);
    const text = JSON.stringify(standupOf(dailyStore));
    for (const hidden of ['Cerrado Oculto', 'Error Oculto', '#cerrado', '#error', 'Tarea cerrada', 'Tarea con error', closed.id, mistaken.id]) expect(text).not.toContain(hidden);
    expect(text).toContain('Abierto Visible');
  });

  test('a contact created in error cannot be relinked, and its channels are in no group', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Abierto Visible', { stage: 'active' });
    const contactId = addContactTo(world, engagement, 'Contacto Error', [{ name: 'email', value: 'error@example.com' }]);
    const unlinked = appendNow(dailyStore.store, engagement, nextKey(), [{ type: 'contact_unlinked', data: { contactId } }]);
    if (unlinked.status !== 'accepted') throw new Error(JSON.stringify(unlinked));
    appendNow(dailyStore.store, { kind: 'contact', id: contactId }, nextKey(), [{ type: 'created_in_error', data: { reason: 'duplicate' } }]);
    expect(appendNow(dailyStore.store, engagement, nextKey(), [{ type: 'event_voided', data: { reason: 'relink' }, voids: unlinked.events[0]?.sequence ?? 0 }])).toMatchObject({ rule: 'linked_contact_in_error' });
    expect(JSON.stringify(standupOf(dailyStore))).not.toContain('error@example.com');
  });
});
