import { describe, expect } from 'vitest';
import type { Subject } from '../../../src/core/events/index.ts';
import { appendNow, createEngagement, createOrganization, idOf, test, versionNow } from '../../support/crm-store.ts';
import type { CrmStore } from '../../support/crm-store.ts';
import { accepted, callIntent } from '../../support/intents.ts';

const invalid = (field: string, rule: string) => ({ status: 'rejected', reason: 'invalid', field, rule });

function setUp(crmStore: CrmStore) {
  const { store } = crmStore;
  const organizationId = idOf(createOrganization(store, 'Northwind Example Co', 'k-log-org'));
  const engagement: Subject = { kind: 'engagement', id: idOf(createEngagement(store, { organizationId, name: 'Store rebuild' }, 'k-log-eng')) };
  let counter = 0;
  const call = (name: string, input: Record<string, unknown>) => {
    counter += 1;
    return callIntent(crmStore, name, { engagementId: engagement.id, version: versionNow(store, engagement), idempotencyKey: `k-log-${String(counter)}`, ...input });
  };
  return { engagement, call };
}

const rowCounts = (crmStore: CrmStore) =>
  Object.fromEntries(Object.entries(crmStore.snapshot()).filter(([table]) => table !== 'event').map(([table, rows]) => [table, rows.length]));

describe('record what happens as it happens (US5)', () => {
  test('US5-1: a log entry of 600 code points is an event with its time and no row', ({ crmStore }) => {
    const { engagement, call } = setUp(crmStore);
    const before = rowCounts(crmStore);
    const text = 'a'.repeat(600);
    const result = accepted(call('add_log_entry', { text }));
    expect(result.events).toMatchObject([{ type: 'log_entry_added', data: { text } }]);
    const stored = crmStore.store.read(engagement).events.at(-1);
    expect(stored).toMatchObject({ type: 'log_entry_added', storedAt: expect.stringMatching(/^\d{4}-/) as unknown });
    expect(rowCounts(crmStore)).toEqual(before);
  });

  test('US5-2: a voided log entry stays stored, marked voided', ({ crmStore }) => {
    const { engagement, call } = setUp(crmStore);
    const sequence = accepted(call('add_log_entry', { text: 'Envié la factura.' })).events[0]?.sequence ?? 0;
    const voided = appendNow(crmStore.store, engagement, 'k-log-void', [{ type: 'event_voided', data: { reason: 'wrong engagement' }, voids: sequence }]);
    expect(voided).toMatchObject({ status: 'accepted' });
    expect(crmStore.store.read(engagement).events.find((event) => event.sequence === sequence)).toMatchObject({ type: 'log_entry_added', voidedBy: sequence + 1 });
  });

  test('text over 600 is too_long', ({ crmStore }) => {
    const { call } = setUp(crmStore);
    const before = crmStore.snapshot();
    expect(call('add_log_entry', { text: 'a'.repeat(601) })).toEqual(invalid('text', 'too_long: 600'));
    expect(crmStore.snapshot()).toEqual(before);
  });

  test('a log entry may name a closed task, not an unknown one', ({ crmStore }) => {
    const { call } = setUp(crmStore);
    const taskId = (accepted(call('add_task', { title: 'Send the proposal' })) as { taskId?: string }).taskId ?? '';
    accepted(call('close_task', { taskId, summary: 'Done.' }));
    expect(call('add_log_entry', { text: 'The client confirmed receipt.', taskId })).toMatchObject({ status: 'accepted' });
    expect(call('add_log_entry', { text: 'T', taskId: 'tsk_999' })).toEqual(invalid('taskId', 'task_not_found'));
  });

  test('Spanish text with accents and an emoji comes back exactly, as NFC', ({ crmStore }) => {
    const { engagement, call } = setUp(crmStore);
    const text = 'Reunión con Ana: aprobó el diseño 🎉 y pidió cambios en la página de pago.';
    accepted(call('add_log_entry', { text: text.normalize('NFD') }));
    expect(crmStore.store.read(engagement).events.at(-1)?.data.text).toBe(text.normalize('NFC'));
  });
});
