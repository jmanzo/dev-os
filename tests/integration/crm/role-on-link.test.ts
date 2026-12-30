import { describe, expect } from 'vitest';
import { appendNow, createContact, createEngagement, createOrganization, idOf, readState, test, versionNow } from '../../support/crm-store.ts';
import type { CrmStore } from '../../support/crm-store.ts';

const invalid = (field: string, rule: string) => ({ status: 'rejected', reason: 'invalid', field, rule });
const link = (contactId: string, engagementRole: string) => ({ type: 'contact_linked', data: { contactId, engagementRole } });

function setUp(crmStore: CrmStore) {
  const org = idOf(createOrganization(crmStore.store, 'Northwind Example Co', 'k-rl-org'));
  const contact = idOf(createContact(crmStore.store, org, 'Ana Example', 'k-rl-con'));
  const a = { kind: 'engagement', id: idOf(createEngagement(crmStore.store, { organizationId: org, name: 'Store rebuild' }, 'k-rl-a')) } as const;
  const b = { kind: 'engagement', id: idOf(createEngagement(crmStore.store, { organizationId: org, name: 'Support' }, 'k-rl-b')) } as const;
  return { org, contact, a, b, contactSubject: { kind: 'contact', id: contact } as const };
}

describe('the engagement role lives on the link (US4)', () => {
  test('one contact, two engagements, two roles', ({ crmStore }) => {
    const { contact, a, b, contactSubject } = setUp(crmStore);
    appendNow(crmStore.store, a, 'k-rl-1', [link(contact, 'client')]);
    appendNow(crmStore.store, b, 'k-rl-2', [link(contact, 'collaborator')]);
    expect(readState(crmStore.db, a).state).toMatchObject({ contacts: [{ contactId: contact, name: 'Ana Example', engagementRole: 'client' }] });
    expect(readState(crmStore.db, b).state).toMatchObject({ contacts: [{ contactId: contact, name: 'Ana Example', engagementRole: 'collaborator' }] });
    const read = readState(crmStore.db, contactSubject).state as Record<string, unknown>;
    expect(read.engagementRole).toBeUndefined();
    expect(read.engagements).toEqual([
      { engagementId: a.id, name: 'Store rebuild', stage: 'identified', engagementRole: 'client' },
      { engagementId: b.id, name: 'Support', stage: 'identified', engagementRole: 'collaborator' },
    ]);
  });

  test('a role change advances only that engagement', ({ crmStore }) => {
    const { contact, a, b, contactSubject } = setUp(crmStore);
    appendNow(crmStore.store, a, 'k-rl-3', [link(contact, 'client')]);
    appendNow(crmStore.store, b, 'k-rl-4', [link(contact, 'collaborator')]);
    const before = [versionNow(crmStore.store, a), versionNow(crmStore.store, b), versionNow(crmStore.store, contactSubject)];
    appendNow(crmStore.store, a, 'k-rl-5', [{ type: 'engagement_role_changed', data: { contactId: contact, engagementRole: 'third_party' } }]);
    expect(versionNow(crmStore.store, a)).toBeGreaterThan(before[0] ?? 0);
    expect([versionNow(crmStore.store, b), versionNow(crmStore.store, contactSubject)]).toEqual(before.slice(1));
    expect(readState(crmStore.db, a).state).toMatchObject({ contacts: [{ engagementRole: 'third_party' }] });
  });

  test('linking twice is already_linked; unlink removes it and keeps the history; linking again makes a new row', ({ crmStore }) => {
    const { contact, a } = setUp(crmStore);
    appendNow(crmStore.store, a, 'k-rl-6', [link(contact, 'client')]);
    expect(appendNow(crmStore.store, a, 'k-rl-7', [link(contact, 'collaborator')])).toEqual(invalid('events[0].data.contactId', 'already_linked'));
    appendNow(crmStore.store, a, 'k-rl-8', [{ type: 'contact_unlinked', data: { contactId: contact } }]);
    expect(readState(crmStore.db, a).state).toMatchObject({ contacts: [] });
    expect(crmStore.store.read(a).events.map((event) => event.type)).toEqual(['engagement_created', 'contact_linked', 'contact_unlinked']);
    const relinked = appendNow(crmStore.store, a, 'k-rl-9', [link(contact, 'collaborator')]);
    if (relinked.status !== 'accepted') throw new Error('expected accepted');
    expect(crmStore.snapshot().engagement_contact).toEqual([
      expect.objectContaining({ contact_id: contact, engagement_role: 'client' }),
      { id: `lnk_${String(relinked.version)}`, created_by: relinked.version, engagement_id: a.id, contact_id: contact, engagement_role: 'collaborator' },
    ]);
  });

  test('role and reference rules', ({ crmStore }) => {
    const { contact, a } = setUp(crmStore);
    expect(appendNow(crmStore.store, a, 'k-rl-10', [link(contact, 'owner')])).toEqual(
      invalid('events[0].data.engagementRole', 'one_of: client, collaborator, third_party'),
    );
    expect(appendNow(crmStore.store, a, 'k-rl-11', [link('con_404', 'client')])).toEqual(invalid('events[0].data.contactId', 'not_found'));
    expect(appendNow(crmStore.store, a, 'k-rl-12', [{ type: 'engagement_role_changed', data: { contactId: contact, engagementRole: 'client' } }])).toEqual(
      invalid('events[0].data.contactId', 'not_linked'),
    );
    expect(appendNow(crmStore.store, a, 'k-rl-13', [{ type: 'contact_unlinked', data: { contactId: contact } }])).toEqual(
      invalid('events[0].data.contactId', 'not_linked'),
    );
    appendNow(crmStore.store, a, 'k-rl-14', [link(contact, 'client')]);
    expect(appendNow(crmStore.store, a, 'k-rl-15', [{ type: 'engagement_role_changed', data: { contactId: contact, engagementRole: 'client' } }])).toEqual(
      invalid('events[0].data.engagementRole', 'no_change'),
    );
    expect(appendNow(crmStore.store, a, 'k-rl-16', [{ type: 'engagement_role_changed', data: { contactId: contact, engagementRole: 'owner' } }])).toEqual(
      invalid('events[0].data.engagementRole', 'one_of: client, collaborator, third_party'),
    );
  });

  test('a contact that moves keeps its link and role', ({ crmStore }) => {
    const { contact, a, contactSubject } = setUp(crmStore);
    const other = idOf(createOrganization(crmStore.store, 'Contoso Example Co', 'k-rl-17'));
    appendNow(crmStore.store, a, 'k-rl-18', [link(contact, 'client')]);
    appendNow(crmStore.store, contactSubject, 'k-rl-19', [{ type: 'contact_changed', data: { organizationId: other } }]);
    expect(readState(crmStore.db, contactSubject).state).toMatchObject({ engagements: [{ engagementId: a.id, engagementRole: 'client' }] });
  });

  test('contact has no role column', ({ crmStore }) => {
    expect(crmStore.db.prepare<[], { name: string }>('PRAGMA table_info(contact)').all().map((column) => column.name)).toEqual([
      'id',
      'created_by',
      'organization_id',
      'name',
    ]);
  });
});
