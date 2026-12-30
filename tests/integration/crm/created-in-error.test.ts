import { describe, expect } from 'vitest';
import type { AppendResult } from '../../../src/core/events/index.ts';
import { appendNow, createContact, createEngagement, createOrganization, idOf, readState, test } from '../../support/crm-store.ts';
import type { CrmStore } from '../../support/crm-store.ts';

const invalid = (field: string, rule: string, extra: Record<string, unknown> = {}) => ({ status: 'rejected', reason: 'invalid', field, rule, ...extra });
const mark = { type: 'created_in_error', data: { reason: 'duplicate' } };
const voidOf = (sequence: number) => ({ type: 'event_voided', data: { reason: 'not a duplicate' }, voids: sequence });
const link = (contactId: string) => ({ type: 'contact_linked', data: { contactId, engagementRole: 'client' } });

function sequenceOf(result: AppendResult): number {
  if (result.status !== 'accepted') throw new Error(`expected accepted, got ${JSON.stringify(result)}`);
  return result.version;
}

function setUp(crmStore: CrmStore) {
  const org = { kind: 'organization', id: idOf(createOrganization(crmStore.store, 'Northwind Example Co', 'k-cie-org')) } as const;
  const contact = { kind: 'contact', id: idOf(createContact(crmStore.store, org.id, 'Ana Example', 'k-cie-con')) } as const;
  const engagement = { kind: 'engagement', id: idOf(createEngagement(crmStore.store, { organizationId: org.id, name: 'Store rebuild' }, 'k-cie-eng')) } as const;
  return { org, contact, engagement };
}

describe('a record created in error (FR-006a)', () => {
  test('a marked engagement reads by ID, drops out of lists, and refuses new events', ({ crmStore }) => {
    const { org, contact, engagement } = setUp(crmStore);
    appendNow(crmStore.store, engagement, 'k-cie-1', [link(contact.id)]);
    appendNow(crmStore.store, engagement, 'k-cie-2', [mark]);
    expect(readState(crmStore.db, engagement).state).toMatchObject({ createdInError: true, contacts: [{ contactId: contact.id }] });
    expect(crmStore.store.read(engagement).events.map((event) => event.type)).toEqual(['engagement_created', 'contact_linked', 'created_in_error']);
    expect(readState(crmStore.db, org).state).toMatchObject({ engagements: [] });
    expect(readState(crmStore.db, contact).state).toMatchObject({ engagements: [] });
    expect(appendNow(crmStore.store, engagement, 'k-cie-3', [{ type: 'stage_changed', data: { stage: 'contacted' } }])).toEqual(
      invalid('subject.id', 'created_in_error'),
    );
    expect(appendNow(crmStore.store, engagement, 'k-cie-4', [mark])).toEqual(invalid('subject.id', 'created_in_error'));
  });

  test('an event after the mark in the same write is created_in_error, as it is in a later write', ({ crmStore }) => {
    const { contact, engagement } = setUp(crmStore);
    const before = crmStore.snapshot();
    expect(appendNow(crmStore.store, engagement, 'k-cie-30', [mark, { type: 'stage_changed', data: { stage: 'contacted' } }])).toEqual(
      invalid('subject.id', 'created_in_error'),
    );
    expect(appendNow(crmStore.store, engagement, 'k-cie-31', [mark, link(contact.id)])).toEqual(invalid('subject.id', 'created_in_error'));
    expect(appendNow(crmStore.store, contact, 'k-cie-32', [mark, { type: 'contact_changed', data: { name: 'Ana Two' } }])).toEqual(
      invalid('subject.id', 'created_in_error'),
    );
    expect(crmStore.snapshot()).toEqual(before);
  });

  test('a void of the mark restores it to every list', ({ crmStore }) => {
    const { org, contact, engagement } = setUp(crmStore);
    appendNow(crmStore.store, engagement, 'k-cie-5', [link(contact.id)]);
    const marked = sequenceOf(appendNow(crmStore.store, engagement, 'k-cie-6', [mark]));
    expect(appendNow(crmStore.store, engagement, 'k-cie-7', [voidOf(marked), { type: 'stage_changed', data: { stage: 'contacted' } }])).toEqual(
      invalid('subject.id', 'created_in_error'),
    );
    expect(appendNow(crmStore.store, engagement, 'k-cie-8', [voidOf(marked)])).toMatchObject({ status: 'accepted' });
    expect(readState(crmStore.db, engagement).state).toMatchObject({ createdInError: false });
    expect(readState(crmStore.db, org).state).toMatchObject({ engagements: [{ engagementId: engagement.id }] });
    expect(readState(crmStore.db, contact).state).toMatchObject({ engagements: [{ engagementId: engagement.id }] });
  });

  test('a contact linked to an unmarked engagement is is_linked; once unlinked it can be marked and no longer linked', ({ crmStore }) => {
    const { org, contact, engagement } = setUp(crmStore);
    appendNow(crmStore.store, engagement, 'k-cie-9', [link(contact.id)]);
    expect(appendNow(crmStore.store, contact, 'k-cie-10', [mark])).toEqual(invalid('subject.id', 'is_linked', { remaining: [engagement.id] }));
    appendNow(crmStore.store, engagement, 'k-cie-11', [{ type: 'contact_unlinked', data: { contactId: contact.id } }]);
    expect(appendNow(crmStore.store, contact, 'k-cie-12', [mark])).toMatchObject({ status: 'accepted' });
    expect(readState(crmStore.db, org).state).toMatchObject({ contacts: [] });
    expect(appendNow(crmStore.store, engagement, 'k-cie-13', [link(contact.id)])).toEqual(invalid('events[0].data.contactId', 'created_in_error'));
  });

  test('an organization with unmarked records is has_records; once they are marked it can be, and nothing new goes into it', ({ crmStore }) => {
    const { org, contact, engagement } = setUp(crmStore);
    expect(appendNow(crmStore.store, org, 'k-cie-14', [mark])).toEqual(invalid('subject.id', 'has_records', { remaining: [contact.id, engagement.id] }));
    appendNow(crmStore.store, contact, 'k-cie-15', [mark]);
    appendNow(crmStore.store, engagement, 'k-cie-16', [mark]);
    expect(appendNow(crmStore.store, org, 'k-cie-17', [mark])).toMatchObject({ status: 'accepted' });
    expect(createContact(crmStore.store, org.id, 'Ben Example', 'k-cie-18')).toEqual(invalid('events[0].data.organizationId', 'created_in_error'));
    expect(createEngagement(crmStore.store, { organizationId: org.id, name: 'x' }, 'k-cie-19')).toEqual(
      invalid('events[0].data.organizationId', 'created_in_error'),
    );
    const other = idOf(createOrganization(crmStore.store, 'Contoso Example Co', 'k-cie-20'));
    const ben = { kind: 'contact', id: idOf(createContact(crmStore.store, other, 'Ben Example', 'k-cie-21')) } as const;
    expect(appendNow(crmStore.store, ben, 'k-cie-22', [{ type: 'contact_changed', data: { organizationId: org.id } }])).toEqual(
      invalid('events[0].data.organizationId', 'created_in_error'),
    );
    expect(createEngagement(crmStore.store, { organizationId: other, name: 'x', earlierEngagementId: engagement.id }, 'k-cie-23')).toEqual(
      invalid('events[0].data.earlierEngagementId', 'created_in_error'),
    );
  });

  test('a contact that moved out does not block the mark', ({ crmStore }) => {
    const { org, contact, engagement } = setUp(crmStore);
    const other = idOf(createOrganization(crmStore.store, 'Contoso Example Co', 'k-cie-24'));
    appendNow(crmStore.store, contact, 'k-cie-25', [{ type: 'contact_changed', data: { organizationId: other } }]);
    appendNow(crmStore.store, engagement, 'k-cie-26', [mark]);
    expect(appendNow(crmStore.store, org, 'k-cie-27', [mark])).toMatchObject({ status: 'accepted' });
  });

  test('marking twice in one write is already_marked', ({ crmStore }) => {
    const { engagement } = setUp(crmStore);
    expect(appendNow(crmStore.store, engagement, 'k-cie-28', [mark, mark])).toEqual(invalid('subject.id', 'already_marked'));
  });

  test('a contact cannot be restored into a marked organization', ({ crmStore }) => {
    const { org, contact, engagement } = setUp(crmStore);
    const marked = sequenceOf(appendNow(crmStore.store, contact, 'k-cie-29', [mark]));
    appendNow(crmStore.store, engagement, 'k-cie-30', [mark]);
    appendNow(crmStore.store, org, 'k-cie-31', [mark]);
    const before = crmStore.snapshot();
    expect(appendNow(crmStore.store, contact, 'k-cie-32', [voidOf(marked)])).toEqual(invalid('events[0].voids', 'organization_in_error'));
    expect(crmStore.snapshot()).toEqual(before);
  });

  test('a void that would link a marked contact again is linked_contact_in_error', ({ crmStore }) => {
    const { contact, engagement } = setUp(crmStore);
    appendNow(crmStore.store, engagement, 'k-cie-33', [link(contact.id)]);
    const unlink = sequenceOf(appendNow(crmStore.store, engagement, 'k-cie-34', [{ type: 'contact_unlinked', data: { contactId: contact.id } }]));
    appendNow(crmStore.store, contact, 'k-cie-35', [mark]);
    expect(appendNow(crmStore.store, engagement, 'k-cie-36', [voidOf(unlink)])).toEqual(invalid('events[0].voids', 'linked_contact_in_error'));
  });

  test('a void after the mark in the same write is created_in_error, as it is in a later write (SC-003)', ({ crmStore }) => {
    const { engagement } = setUp(crmStore);
    const contacted = sequenceOf(appendNow(crmStore.store, engagement, 'k-cie-37', [{ type: 'stage_changed', data: { stage: 'contacted' } }]));
    const before = crmStore.snapshot();
    expect(appendNow(crmStore.store, engagement, 'k-cie-38', [mark, voidOf(contacted)])).toEqual(invalid('subject.id', 'created_in_error'));
    expect(crmStore.snapshot()).toEqual(before);
    appendNow(crmStore.store, engagement, 'k-cie-39', [mark]);
    expect(appendNow(crmStore.store, engagement, 'k-cie-40', [voidOf(contacted)])).toEqual(invalid('subject.id', 'created_in_error'));
  });

  test('a void batched before the mark still checks the state just after the void (SC-003)', ({ crmStore }) => {
    const { contact, engagement } = setUp(crmStore);
    appendNow(crmStore.store, engagement, 'k-cie-41', [link(contact.id)]);
    const unlink = sequenceOf(appendNow(crmStore.store, engagement, 'k-cie-42', [{ type: 'contact_unlinked', data: { contactId: contact.id } }]));
    appendNow(crmStore.store, contact, 'k-cie-43', [mark]);
    const before = crmStore.snapshot();
    expect(appendNow(crmStore.store, engagement, 'k-cie-44', [voidOf(unlink), mark])).toEqual(invalid('events[0].voids', 'linked_contact_in_error'));
    expect(crmStore.snapshot()).toEqual(before);
  });
});
