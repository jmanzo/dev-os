import { describe, expect } from 'vitest';
import { appendNow, create, readState, test } from '../../support/crm-store.ts';
import { callIntent } from '../../support/intents.ts';
import { storeLeads } from '../../support/stored-leads.ts';

const organization = (id: string) => ({ kind: 'organization' as const, id });

describe('what earlier releases stored about leads stays readable (017, US3)', () => {
  test('read_subject returns the leads summary of each organization', ({ dailyStore }) => {
    const { open, dropped, converted, inError } = storeLeads(dailyStore);
    const leadsOf = (id: string) => (readState(dailyStore.db, organization(id)).state as { leads: unknown[] }).leads;
    expect(leadsOf(open.organizationId)).toEqual([{ leadId: open.leadId, serviceLine: 'cro', status: 'open', leadStage: 'contacted', followUp: '2026-12-10', createdInError: false }]);
    expect(leadsOf(dropped.organizationId)).toEqual([{ leadId: dropped.leadId, serviceLine: 'photography', status: 'dropped', leadStage: 'contacted', followUp: '2026-11-27', createdInError: false }]);
    expect(leadsOf(converted.organizationId)).toEqual([{ leadId: converted.leadId, serviceLine: 'development', status: 'converted', leadStage: 'contacted', followUp: '2026-11-27', createdInError: false }]);
    expect(leadsOf(inError.organizationId)).toEqual([{ leadId: inError.leadId, serviceLine: 'seo', status: 'open', leadStage: 'to_contact', followUp: null, createdInError: true }]);
  });

  test('read_events returns every event with its data', ({ dailyStore }) => {
    const { open, dropped } = storeLeads(dailyStore);
    const read = (id: string) => callIntent(dailyStore, 'read_events', { subject: organization(id) }) as unknown as { events: { type: string; data: Record<string, unknown> }[] };
    expect(read(open.organizationId).events.map((event) => event.type)).toEqual([
      'organization_created',
      'lead_added',
      'touch_added',
      'touch_added',
      'lead_note_added',
      'lead_note_retired',
      'lead_contact_changed',
      'follow_up_set',
    ]);
    expect(read(dropped.organizationId).events.at(-1)).toMatchObject({ type: 'lead_dropped', data: { leadId: dropped.leadId, reason: 'lost' } });
  });

  test('the engagement a lead was converted into has the same brief and is counted by the report', ({ dailyStore }) => {
    const { converted } = storeLeads(dailyStore);
    const { engagementId, contactId, organizationId } = converted;
    expect(callIntent(dailyStore, 'engagement_brief', { engagementId })).toMatchObject({
      status: 'ok',
      name: 'Contoso Example Co',
      stage: 'conversation',
      engagementType: 'scoped',
      serviceLine: 'development',
      organization: { organizationId, name: 'Contoso Example Co' },
      contacts: [{ contactId, name: 'Carla Prueba', engagementRole: 'client' }],
      openTasks: [{ title: 'Responder a Carla Prueba', dueDate: '2026-11-25' }],
      logEntries: [{ text: 'Carla respondió: quiere una llamada.' }],
    });
    expect(callIntent(dailyStore, 'acquisition_report', {})).toMatchObject({ rows: [{ source: 'linkedin', prospects: 1, acquisitions: 0 }] });
  });

  test('the service line, source and channel name of a stored lead are still near-match candidates', ({ dailyStore }) => {
    const { dropped, converted } = storeLeads(dailyStore);
    const engagement = (data: Record<string, unknown>) =>
      create(dailyStore.store, 'engagement', 'k-near', [{ type: 'engagement_created', data: { organizationId: dropped.organizationId, name: 'Fotos', engagementType: 'scoped', ...data } }]);
    expect(engagement({ serviceLine: 'photografy' })).toMatchObject({ field: 'events[0].data.serviceLine', rule: 'near_match', nearMatches: ['photography'] });
    expect(engagement({ source: 'linkdin' })).toMatchObject({ field: 'events[0].data.source', rule: 'near_match', nearMatches: ['linkedin'] });
    expect(
      appendNow(dailyStore.store, { kind: 'contact', id: converted.contactId }, 'k-near-channel', [{ type: 'channel_added', data: { name: 'instagran', value: '@carla' } }]),
    ).toMatchObject({ field: 'events[0].data.name', rule: 'near_match', nearMatches: ['instagram'] });
  });
});
