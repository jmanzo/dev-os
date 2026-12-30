import { describe, expect } from 'vitest';
import { createContact, createOrganization, idOf } from '../../support/crm-store.ts';
import { realisticStandup } from '../../support/daily-fixtures.ts';
import { callIntent } from '../../support/intents.ts';
import { storeLeadEvent } from '../../support/stored-leads.ts';
import { test } from '../../support/work-folder.ts';

describe('leads stay out of the standup (SC-005, FR-031)', () => {
  test('500 stored open leads with touches leave the standup unchanged', ({ dailyStore }) => {
    realisticStandup(dailyStore);
    const before = callIntent(dailyStore, 'standup', {});
    const { store, db } = dailyStore;
    for (let index = 0; index < 500; index += 1) {
      const organizationId = idOf(createOrganization(store, `Lead Shop ${String(index)}`, `k-sl-org-${String(index)}`));
      const contactId = idOf(createContact(store, organizationId, `Contacto ${String(index)}`, `k-sl-con-${String(index)}`));
      const added = storeLeadEvent(db, organizationId, 'lead_added', { serviceLine: 'cro', source: 'linkedin', contactId });
      storeLeadEvent(db, organizationId, 'touch_added', { leadId: `led_${String(added)}`, channel: 'linkedin', summary: 'Hook.', followUp: '2026-11-27' });
    }
    const after = callIntent(dailyStore, 'standup', {});
    expect(after).toEqual(before);
    expect(Array.from(JSON.stringify(after)).length).toBe(Array.from(JSON.stringify(before)).length);
  });
});
