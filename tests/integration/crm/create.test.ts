import { describe, expect } from 'vitest';
import { readSubject } from '../../../src/core/crm/read.ts';
import { create, createContact, createEngagement, createOrganization, idOf, readState, test } from '../../support/crm-store.ts';

const invalid = (field: string, rule: string) => ({ status: 'rejected', reason: 'invalid', field, rule });

describe('records are created with store-assigned IDs (US1, FR-004)', () => {
  test('an organization is org_1, version 1, with its row', ({ crmStore }) => {
    const result = createOrganization(crmStore.store, 'Northwind Example Co', 'k-create-1');
    expect(result).toMatchObject({ status: 'accepted', version: 1, events: [{ subject: { kind: 'organization', id: 'org_1' } }] });
    expect(crmStore.snapshot().organization).toEqual([{ id: 'org_1', created_by: 1, name: 'Northwind Example Co' }]);
  });

  test('a contact in it is con_2', ({ crmStore }) => {
    const org = idOf(createOrganization(crmStore.store, 'Northwind Example Co', 'k-create-2'));
    const contact = createContact(crmStore.store, org, 'Ana Example', 'k-create-3');
    expect(idOf(contact)).toBe('con_2');
    expect(crmStore.snapshot().contact).toEqual([{ id: 'con_2', created_by: 2, organization_id: org, name: 'Ana Example' }]);
  });

  test('an engagement with no stage starts identified; one created active starts active', ({ crmStore }) => {
    const org = idOf(createOrganization(crmStore.store, 'Northwind Example Co', 'k-create-4'));
    idOf(createEngagement(crmStore.store, { organizationId: org, name: 'Store rebuild' }, 'k-create-5'));
    idOf(createEngagement(crmStore.store, { organizationId: org, name: 'Support', engagementType: 'ongoing', stage: 'active' }, 'k-create-6'));
    expect(crmStore.snapshot().engagement).toMatchObject([
      { name: 'Store rebuild', engagement_type: 'scoped', stage: 'identified', service_line: null, source: null, earlier_engagement_id: null },
      { name: 'Support', engagement_type: 'ongoing', stage: 'active' },
    ]);
  });

  test('a closed or unknown starting stage, and an unknown engagement type, are one_of', ({ crmStore }) => {
    const org = idOf(createOrganization(crmStore.store, 'Northwind Example Co', 'k-create-7'));
    expect(createEngagement(crmStore.store, { organizationId: org, name: 'x', stage: 'closed' }, 'k-create-8')).toEqual(
      invalid('events[0].data.stage', 'one_of: identified, contacted, conversation, proposal, active, waiting, paused'),
    );
    expect(createEngagement(crmStore.store, { organizationId: org, name: 'x', engagementType: 'retainer' }, 'k-create-9')).toEqual(
      invalid('events[0].data.engagementType', 'one_of: scoped, ongoing'),
    );
  });

  test('a reference to a missing organization or earlier engagement is not_found', ({ crmStore }) => {
    expect(createContact(crmStore.store, 'org_404', 'Ana Example', 'k-create-10')).toEqual(invalid('events[0].data.organizationId', 'not_found'));
    expect(createEngagement(crmStore.store, { organizationId: 'org_404', name: 'x' }, 'k-create-11')).toEqual(
      invalid('events[0].data.organizationId', 'not_found'),
    );
    const org = idOf(createOrganization(crmStore.store, 'Northwind Example Co', 'k-create-12'));
    expect(createEngagement(crmStore.store, { organizationId: org, name: 'x', earlierEngagementId: 'eng_404' }, 'k-create-13')).toEqual(
      invalid('events[0].data.earlierEngagementId', 'not_found'),
    );
  });

  test('an earlier engagement in another organization is other_organization', ({ crmStore }) => {
    const one = idOf(createOrganization(crmStore.store, 'Northwind Example Co', 'k-create-14'));
    const two = idOf(createOrganization(crmStore.store, 'Contoso Example Co', 'k-create-15'));
    const earlier = idOf(createEngagement(crmStore.store, { organizationId: one, name: 'First' }, 'k-create-16'));
    expect(createEngagement(crmStore.store, { organizationId: two, name: 'x', earlierEngagementId: earlier }, 'k-create-17')).toEqual(
      invalid('events[0].data.earlierEngagementId', 'other_organization'),
    );
    expect(idOf(createEngagement(crmStore.store, { organizationId: one, name: 'Second', earlierEngagementId: earlier }, 'k-create-18'))).toMatch(/^eng_/);
  });

  test('an identical retry returns the same ID and adds no row; the same key with another name is key_conflict', ({ crmStore }) => {
    const first = createOrganization(crmStore.store, 'Northwind Example Co', 'k-create-19');
    const org = idOf(first);
    const contact = createContact(crmStore.store, org, 'Ana Example', 'k-create-20');
    const engagement = createEngagement(crmStore.store, { organizationId: org, name: 'Store rebuild' }, 'k-create-21');
    const before = crmStore.snapshot();
    expect(createOrganization(crmStore.store, 'Northwind Example Co', 'k-create-19')).toEqual(first);
    expect(createContact(crmStore.store, org, 'Ana Example', 'k-create-20')).toEqual(contact);
    expect(createEngagement(crmStore.store, { organizationId: org, name: 'Store rebuild' }, 'k-create-21')).toEqual(engagement);
    expect(crmStore.snapshot()).toEqual(before);
    expect(createOrganization(crmStore.store, 'Contoso Example Co', 'k-create-19')).toEqual({ status: 'rejected', reason: 'key_conflict' });
  });

  test('an empty or whitespace name is empty', ({ crmStore }) => {
    expect(createOrganization(crmStore.store, '', 'k-create-22')).toEqual(invalid('events[0].data.name', 'empty'));
    expect(createOrganization(crmStore.store, '   ', 'k-create-23')).toEqual(invalid('events[0].data.name', 'empty'));
    const org = idOf(createOrganization(crmStore.store, 'Northwind Example Co', 'k-create-24'));
    expect(createContact(crmStore.store, org, ' ', 'k-create-25')).toEqual(invalid('events[0].data.name', 'empty'));
    expect(createEngagement(crmStore.store, { organizationId: org, name: '' }, 'k-create-26')).toEqual(invalid('events[0].data.name', 'empty'));
  });

  test('a write with an ID that starts with a creation type is not_allowed', ({ crmStore }) => {
    const org = idOf(createOrganization(crmStore.store, 'Northwind Example Co', 'k-create-27'));
    expect(
      crmStore.store.append({ subject: { kind: 'organization', id: org }, version: 1, idempotencyKey: 'k-create-28', events: [{ type: 'organization_created', data: { name: 'x' } }] }),
    ).toEqual(invalid('subject.id', 'not_allowed'));
    expect(create(crmStore.store, 'organization', 'k-create-29', [{ type: 'organization_changed', data: { name: 'x' } }])).toEqual(
      invalid('subject.id', 'missing'),
    );
  });
});

describe('read_subject returns state and version (US1, FR-019)', () => {
  test('each record reads back with its facts, lists and version', ({ crmStore }) => {
    const org = idOf(createOrganization(crmStore.store, 'Northwind Example Co', 'k-read-1'));
    const contact = idOf(createContact(crmStore.store, org, 'Ana Example', 'k-read-2'));
    const engagement = idOf(createEngagement(crmStore.store, { organizationId: org, name: 'Store rebuild', source: 'upwork' }, 'k-read-3'));
    expect(readState(crmStore.db, { kind: 'organization', id: org })).toEqual({
      status: 'ok',
      subject: { kind: 'organization', id: org },
      version: 1,
      state: {
        id: org,
        name: 'Northwind Example Co',
        createdInError: false,
        website: null,
        domain: null,
        doNotContact: false,
        leads: [],
        engagements: [{ engagementId: engagement, name: 'Store rebuild', stage: 'identified', hasContract: false }],
        contacts: [{ contactId: contact, name: 'Ana Example' }],
      },
    });
    expect(readState(crmStore.db, { kind: 'contact', id: contact })).toMatchObject({
      version: 2,
      state: { id: contact, name: 'Ana Example', organizationId: org, organization: { organizationId: org, name: 'Northwind Example Co' }, channels: [] },
    });
    expect(readState(crmStore.db, { kind: 'engagement', id: engagement })).toMatchObject({
      version: 3,
      state: { stage: 'identified', source: 'upwork', organization: { organizationId: org, name: 'Northwind Example Co' }, mainChannel: null },
    });
  });

  test('read rejections name the field', ({ crmStore }) => {
    expect(readSubject(crmStore.db, 'org_1')).toEqual(invalid('subject', 'not_object'));
    expect(readSubject(crmStore.db, { kind: 'widget', id: 'org_1' })).toEqual(invalid('subject.kind', 'wrong_kind'));
    expect(readSubject(crmStore.db, { kind: 'agent', id: 'agt_1' })).toEqual(invalid('subject.kind', 'wrong_kind'));
    expect(readSubject(crmStore.db, { kind: 'contact', id: '' })).toEqual(invalid('subject.id', 'wrong_kind'));
    expect(readSubject(crmStore.db, { kind: 'contact', id: 'con_404' })).toEqual(invalid('subject.id', 'not_found'));
  });
});

describe('accents and emoji are stored and read back exactly (Edge Cases, FR-026)', () => {
  const orgName = 'Panadería Ñandú Example 🥐';
  const contactName = 'José Pérez Example 👋';
  const channelValue = 'José Pérez · +1 555 0150 ☎️';
  const reason = 'duplicado de Panadería 🥐';

  test('names, a reason and a channel value round-trip byte for byte; a vocabulary value keeps its accent', ({ crmStore }) => {
    const org = idOf(createOrganization(crmStore.store, orgName, 'k-create-u1'));
    const contact = idOf(
      create(crmStore.store, 'contact', 'k-create-u2', [
        { type: 'contact_created', data: { organizationId: org, name: contactName } },
        { type: 'channel_added', data: { name: 'WhatsApp', value: channelValue } },
      ]),
    );
    const engagement = idOf(createEngagement(crmStore.store, { organizationId: org, name: 'Tienda nueva ✨', source: '  Référido ' }, 'k-create-u3'));
    const duplicate = idOf(createEngagement(crmStore.store, { organizationId: org, name: 'Tienda nueva ✨ (2)' }, 'k-create-u4'));
    expect(
      crmStore.store.append({
        subject: { kind: 'engagement', id: duplicate },
        version: crmStore.store.read({ kind: 'engagement', id: duplicate }).version,
        idempotencyKey: 'k-create-u5',
        events: [{ type: 'created_in_error', data: { reason } }],
      }),
    ).toMatchObject({ status: 'accepted' });

    expect(readState(crmStore.db, { kind: 'organization', id: org }).state).toMatchObject({ name: orgName });
    expect(readState(crmStore.db, { kind: 'contact', id: contact }).state).toMatchObject({
      name: contactName,
      organization: { name: orgName },
      channels: [{ name: 'whatsapp', value: channelValue }],
    });
    expect(readState(crmStore.db, { kind: 'engagement', id: engagement }).state).toMatchObject({ name: 'Tienda nueva ✨', source: 'référido' });
    expect(crmStore.store.read({ kind: 'engagement', id: duplicate }).events.at(-1)).toMatchObject({ type: 'created_in_error', data: { reason } });
    expect(crmStore.snapshot()).toMatchObject({
      organization: [{ name: orgName }],
      contact: [{ name: contactName }],
      channel: [{ value: channelValue }],
      engagement: [{ source: 'référido' }, { name: 'Tienda nueva ✨ (2)' }],
    });
  });
});
