import type Database from 'better-sqlite3';
import type { NewEvent } from '../../src/core/events/index.ts';
import { create, createContact, createOrganization, idOf } from './crm-store.ts';
import type { CrmStore } from './crm-store.ts';

export const leadsStoredAt = '2026-11-25T15:00:00.000Z';

type Data = Record<string, unknown>;

// Nothing in src/ can write a lead any more, so the tests insert what earlier releases stored.
export function storeLeadEvent(db: Database.Database, organizationId: string, type: string, data: Data, voids: number | null = null): number {
  const { next } = db.prepare('SELECT COALESCE(MAX(sequence), 0) + 1 AS next FROM event').get() as { next: number };
  db.prepare(
    "INSERT INTO event (sequence, subject_kind, subject_id, event_type, data, stored_at, idempotency_key, write_fingerprint, voids) VALUES (?, 'organization', ?, ?, ?, ?, ?, ?, ?)",
  ).run(next, organizationId, type, JSON.stringify(data), leadsStoredAt, `k-stored-${String(next)}`, 'f'.repeat(64), voids);
  if (type === 'lead_added') {
    db.prepare('INSERT INTO lead (id, created_by, organization_id, service_line, source) VALUES (?, ?, ?, ?, ?)').run(`led_${String(next)}`, next, organizationId, data.serviceLine, data.source);
  }
  return next;
}

export type WriteLeadEvent = (organizationId: string, type: string, data: Data) => number;

export type StoredLead = { organizationId: string; contactId: string; leadId: string; sequences: Record<string, number> };
export type StoredLeads = { open: StoredLead; dropped: StoredLead; converted: StoredLead & { engagementId: string }; inError: StoredLead };

export const convertedEngagement = (organizationId: string, contactId: string): NewEvent[] => [
  { type: 'engagement_created', data: { organizationId, name: 'Contoso Example Co', engagementType: 'scoped', stage: 'conversation', serviceLine: 'development', source: 'linkedin' } },
  { type: 'contact_linked', data: { contactId, engagementRole: 'client' } },
  { type: 'log_entry_added', data: { text: 'Carla respondió: quiere una llamada.' } },
  { type: 'task_added', data: { title: 'Responder a Carla Prueba', dueDate: '2026-11-25' } },
];

export function storeLeads(crmStore: Pick<CrmStore, 'store' | 'db'>, write: WriteLeadEvent = (...event) => storeLeadEvent(crmStore.db, ...event)): StoredLeads {
  const { store } = crmStore;
  const lead = (name: string, contactName: string, serviceLine: string): StoredLead => {
    const organizationId = idOf(createOrganization(store, name, `k-sl-org-${serviceLine}`));
    const contactId = idOf(createContact(store, organizationId, contactName, `k-sl-con-${serviceLine}`));
    const added = write(organizationId, 'lead_added', { serviceLine, source: 'linkedin', contactId, confirmNewServiceLine: true });
    return { organizationId, contactId, leadId: `led_${String(added)}`, sequences: { lead_added: added } };
  };
  const on = (target: StoredLead, name: string, type: string, data: Data): void => {
    target.sequences[name] = write(target.organizationId, type, { leadId: target.leadId, ...data });
  };

  const open = lead('Acme Studio', 'Ana Prueba', 'cro');
  on(open, 'warm_up', 'touch_added', { channel: 'linkedin', summary: 'Conexión enviada.', warmUp: true, confirmNewChannel: true, followUp: '2026-12-02' });
  on(open, 'touch_added', 'touch_added', { channel: 'linkedin', summary: 'Hook: pregunta corta.', followUp: '2026-11-27' });
  on(open, 'lead_note_added', 'lead_note_added', { text: 'Vuelve el lunes.' });
  on(open, 'lead_note_retired', 'lead_note_retired', { noteId: `lnt_${String(open.sequences.lead_note_added)}` });
  const colleague = idOf(createContact(store, open.organizationId, 'Ben Prueba', 'k-sl-colleague'));
  on(open, 'lead_contact_changed', 'lead_contact_changed', { contactId: colleague });
  on(open, 'follow_up_set', 'follow_up_set', { date: '2026-12-10' });

  const dropped = lead('Northwind Example Co', 'Dan Prueba', 'photography');
  on(dropped, 'touch_added', 'touch_added', { channel: 'instagram', summary: 'Hook.', confirmNewChannel: true, followUp: '2026-11-27' });
  on(dropped, 'lead_dropped', 'lead_dropped', { reason: 'lost' });

  const converted = lead('Contoso Example Co', 'Carla Prueba', 'development');
  on(converted, 'touch_added', 'touch_added', { channel: 'linkedin', summary: 'Hook.', followUp: '2026-11-27' });
  const engagementId = idOf(create(store, 'engagement', 'k-sl-eng', convertedEngagement(converted.organizationId, converted.contactId)));
  on(converted, 'lead_converted', 'lead_converted', { engagementId });

  const inError = lead('Fabrikam Example Co', 'Eva Prueba', 'seo');
  on(inError, 'lead_created_in_error', 'lead_created_in_error', { reason: 'Empresa equivocada.' });

  return { open, dropped, converted: { ...converted, engagementId }, inError };
}
