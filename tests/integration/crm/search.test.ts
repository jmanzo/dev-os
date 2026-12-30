import { describe, expect } from 'vitest';
import { appendNow, createContact, createEngagement, createOrganization, idOf, test, versionNow } from '../../support/crm-store.ts';
import { callIntent } from '../../support/intents.ts';
import { storeLeadEvent } from '../../support/stored-leads.ts';

type Candidate = { organizationId: string; name: string; matchedBy: string; contacts: { contactId: string; name: string; matchedChannel: string | null }[] };
type Found = { status: 'ok'; candidates: Candidate[]; more: number };

describe('search returns candidates and never picks one (R13)', () => {
  test('by name, website and channel, with open engagements and the do-not-contact mark', ({ crmStore }) => {
    const { store, db } = crmStore;
    const acme = idOf(createOrganization(store, 'Acme Studio', 'k-org-1'));
    appendNow(store, { kind: 'organization', id: acme }, 'k-w', [{ type: 'website_set', data: { website: 'https://www.acme.com' } }]);
    const ana = idOf(store.append({
      subject: { kind: 'contact' },
      version: 0,
      idempotencyKey: 'k-ana',
      events: [
        { type: 'contact_created', data: { organizationId: acme, name: 'Ana Prueba' } },
        { type: 'channel_added', data: { name: 'email', value: 'ana@acme.example' } },
      ],
    }));
    const norte = idOf(createOrganization(store, 'Ácme Norte', 'k-org-2'));
    storeLeadEvent(db, acme, 'lead_added', { serviceLine: 'cro', source: 'linkedin' });
    const engagementId = idOf(createEngagement(store, { organizationId: acme, name: 'Tienda', serviceLine: 'development' }, 'k-eng'));
    const closed = idOf(createEngagement(store, { organizationId: acme, name: 'Anterior', serviceLine: 'seo' }, 'k-eng-2'));
    appendNow(store, { kind: 'engagement', id: closed }, 'k-close', [{ type: 'engagement_closed', data: { closeReason: 'completed' } }]);

    const byName = callIntent(crmStore, 'search', { text: 'ACME' }) as unknown as Found;
    expect(byName.candidates.map((candidate) => candidate.organizationId)).toEqual([acme, norte]);
    expect(byName.more).toBe(0);
    expect(byName.candidates[0]).toEqual({
      organizationId: acme,
      name: 'Acme Studio',
      website: 'https://www.acme.com',
      doNotContact: false,
      version: versionNow(store, { kind: 'organization', id: acme }),
      matchedBy: 'name',
      contacts: [],
      openEngagements: [{ engagementId, name: 'Tienda', stage: 'identified', serviceLine: 'development' }],
    });
    const marked = appendNow(store, { kind: 'organization', id: norte }, 'k-dnc', [{ type: 'do_not_contact_set', data: {} }]);
    expect(marked.status).toBe('accepted');
    expect(callIntent(crmStore, 'search', { text: 'norte' })).toMatchObject({ candidates: [{ organizationId: norte, doNotContact: true }] });

    const byWebsite = callIntent(crmStore, 'search', { text: 'acme.com/contact' }) as unknown as Found;
    expect(byWebsite.candidates[0]).toMatchObject({ organizationId: acme, matchedBy: 'website' });

    const byChannel = callIntent(crmStore, 'search', { text: 'ANA@acme.example' }) as unknown as Found;
    expect(byChannel.candidates[0]).toMatchObject({ organizationId: acme, matchedBy: 'channel', contacts: [{ contactId: ana, name: 'Ana Prueba', matchedChannel: 'email' }] });

    const byContact = callIntent(crmStore, 'search', { text: 'prueba' }) as unknown as Found;
    expect(byContact.candidates).toMatchObject([{ organizationId: acme, matchedBy: 'name', contacts: [{ contactId: ana, matchedChannel: null }] }]);
  });

  test('records in error are left out, ten at most, and the text is checked', ({ crmStore }) => {
    const { store } = crmStore;
    for (let index = 0; index < 13; index += 1) idOf(createOrganization(store, `Tienda ${String(index).padStart(2, '0')}`, `k-org-${String(index)}`));
    const wrong = idOf(createOrganization(store, 'Tienda Errónea', 'k-org-wrong'));
    appendNow(store, { kind: 'organization', id: wrong }, 'k-mark', [{ type: 'created_in_error', data: { reason: 'duplicado' } }]);
    const contact = idOf(createContact(store, idOf(createOrganization(store, 'Otra', 'k-org-x')), 'Tienda Persona', 'k-con'));
    appendNow(store, { kind: 'contact', id: contact }, 'k-mark-con', [{ type: 'created_in_error', data: { reason: 'duplicado' } }]);

    const found = callIntent(crmStore, 'search', { text: 'tienda' }) as unknown as Found;
    expect(found.candidates).toHaveLength(10);
    expect(found.more).toBe(3);
    expect(found.candidates.map((candidate) => candidate.name)).not.toContain('Tienda Errónea');
    expect(found.candidates.map((candidate) => candidate.name)).not.toContain('Otra');

    expect(callIntent(crmStore, 'search', { text: '' })).toMatchObject({ status: 'rejected', reason: 'invalid', field: 'text' });
    expect(callIntent(crmStore, 'search', { text: 'a'.repeat(201) })).toMatchObject({ status: 'rejected', reason: 'invalid', field: 'text', rule: 'too_long: 200' });
    expect(callIntent(crmStore, 'search', { text: 'a', extra: 1 })).toMatchObject({ status: 'rejected', reason: 'invalid', field: 'extra', rule: 'not_defined' });
  });
});
