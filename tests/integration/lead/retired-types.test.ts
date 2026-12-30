import { describe, expect } from 'vitest';
import { retiredTypes } from '../../../src/core/lead/event-types.ts';
import { appendNow, create, createOrganization, idOf, readState, test } from '../../support/crm-store.ts';
import { storeLeadEvent, storeLeads } from '../../support/stored-leads.ts';
import type { StoredLeads } from '../../support/stored-leads.ts';

const organization = (id: string) => ({ kind: 'organization' as const, id });
const rejected = (field: string) => ({ status: 'rejected', reason: 'invalid', field, rule: 'retired_type' });

const eventsOn = (leadId: string, contactId: string, engagementId: string): Record<string, Record<string, unknown>> => ({
  lead_added: { serviceLine: 'ads', source: 'linkedin', confirmNewServiceLine: true },
  touch_added: { leadId, channel: 'linkedin', summary: 'Hola.' },
  follow_up_set: { leadId, date: '2099-01-01' },
  lead_contact_changed: { leadId, contactId },
  lead_note_added: { leadId, text: 'Nota.' },
  lead_note_retired: { leadId, noteId: 'lnt_1' },
  lead_converted: { leadId, engagementId },
  lead_dropped: { leadId, reason: 'lost' },
  lead_created_in_error: { leadId, reason: 'Error.' },
});

const storedOf = (leads: StoredLeads): Record<string, { organizationId: string; sequence: number | undefined }> => {
  const at = (lead: StoredLeads['open'], name: string) => ({ organizationId: lead.organizationId, sequence: lead.sequences[name] });
  return {
    lead_added: at(leads.open, 'lead_added'),
    touch_added: at(leads.open, 'touch_added'),
    follow_up_set: at(leads.open, 'follow_up_set'),
    lead_contact_changed: at(leads.open, 'lead_contact_changed'),
    lead_note_added: at(leads.open, 'lead_note_added'),
    lead_note_retired: at(leads.open, 'lead_note_retired'),
    lead_converted: at(leads.converted, 'lead_converted'),
    lead_dropped: at(leads.dropped, 'lead_dropped'),
    lead_created_in_error: at(leads.inError, 'lead_created_in_error'),
  };
};

const names = Object.keys(eventsOn('', '', ''));

describe('lead and touch events take no new writes (017, FR-009)', () => {
  test('the nine retired types', () => {
    expect([...retiredTypes].sort()).toEqual([...names].sort());
  });

  test.for(names)('%s is rejected alone, after a valid event and in a creation write', (type, { crmStore }) => {
    const { open, converted } = storeLeads(crmStore);
    const event = { type, data: eventsOn(open.leadId, open.contactId, converted.engagementId)[type] ?? {} };
    const before = crmStore.snapshot();
    expect(appendNow(crmStore.store, organization(open.organizationId), 'k-r-1', [event])).toEqual(rejected('events[0].type'));
    expect(appendNow(crmStore.store, organization(open.organizationId), 'k-r-2', [{ type: 'organization_changed', data: { name: 'Otro nombre' } }, event])).toEqual(rejected('events[1].type'));
    expect(create(crmStore.store, 'organization', 'k-r-3', [{ type: 'organization_created', data: { name: 'Nueva' } }, event])).toEqual(rejected('events[1].type'));
    expect(crmStore.snapshot()).toEqual(before);
  });

  test.for(names)('%s with a missing or an unlisted field is retired_type, not a data error', (type, { crmStore }) => {
    const { open, converted } = storeLeads(crmStore);
    const data = eventsOn(open.leadId, open.contactId, converted.engagementId)[type] ?? {};
    const before = crmStore.snapshot();
    expect(appendNow(crmStore.store, organization(open.organizationId), 'k-m-1', [{ type, data: {} }])).toEqual(rejected('events[0].type'));
    expect(appendNow(crmStore.store, organization(open.organizationId), 'k-m-2', [{ type: 'organization_changed', data: { name: 'Otro nombre' } }, { type, data: { ...data, colour: 'red' } }])).toEqual(rejected('events[1].type'));
    expect(create(crmStore.store, 'organization', 'k-m-3', [{ type: 'organization_created', data: { name: 'Nueva' } }, { type, data: {} }])).toEqual(rejected('events[1].type'));
    expect(crmStore.snapshot()).toEqual(before);
  });

  test.for(names)('a void of a stored %s is rejected', (type, { crmStore }) => {
    const leads = storeLeads(crmStore);
    const stored = storedOf(leads)[type];
    if (stored?.sequence === undefined) throw new Error(`no stored ${type}`);
    const before = crmStore.snapshot();
    expect(appendNow(crmStore.store, organization(stored.organizationId), 'k-v-1', [{ type: 'event_voided', data: { reason: 'error' }, voids: stored.sequence }])).toEqual(rejected('events[0].voids'));
    expect(crmStore.snapshot()).toEqual(before);
    expect(readState(crmStore.db, organization(leads.dropped.organizationId)).state).toMatchObject({ leads: [{ status: 'dropped' }] });
  });

  test('website_set and do_not_contact_set still work and can be voided, even beside an open stored lead', ({ crmStore }) => {
    const { open } = storeLeads(crmStore);
    const subject = organization(open.organizationId);
    for (const [event, on, off] of [
      [{ type: 'website_set', data: { website: 'acme.example' } }, { website: 'acme.example' }, { website: null }],
      [{ type: 'do_not_contact_set', data: {} }, { doNotContact: true }, { doNotContact: false }],
    ] as const) {
      const set = appendNow(crmStore.store, subject, `k-w-${event.type}`, [event]);
      expect(set).toMatchObject({ status: 'accepted' });
      expect(readState(crmStore.db, subject).state).toMatchObject(on);
      expect(appendNow(crmStore.store, subject, `k-w-void-${event.type}`, [{ type: 'event_voided', data: { reason: 'error' }, voids: set.status === 'accepted' ? set.version : 0 }])).toMatchObject({ status: 'accepted' });
      expect(readState(crmStore.db, subject).state).toMatchObject(off);
    }
  });

  test('a stored void still counts: a lead whose drop was voided reads as open', ({ crmStore }) => {
    const { dropped } = storeLeads(crmStore);
    storeLeadEvent(crmStore.db, dropped.organizationId, 'event_voided', { reason: 'error' }, dropped.sequences.lead_dropped);
    expect(readState(crmStore.db, organization(dropped.organizationId)).state).toMatchObject({ leads: [{ status: 'open' }] });
  });

  test('an organization with an open stored lead can be marked as created in error', ({ crmStore }) => {
    const organizationId = idOf(createOrganization(crmStore.store, 'Duplicada', 'k-dup'));
    storeLeadEvent(crmStore.db, organizationId, 'lead_added', { serviceLine: 'cro', source: 'linkedin' });
    expect(appendNow(crmStore.store, organization(organizationId), 'k-mark', [{ type: 'created_in_error', data: { reason: 'duplicado' } }])).toMatchObject({ status: 'accepted' });
  });
});
