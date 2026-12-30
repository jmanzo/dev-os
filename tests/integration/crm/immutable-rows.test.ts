import { describe, expect } from 'vitest';
import { operations } from '../../../src/server/operations.ts';
import { appendNow, createContact, createEngagement, createOrganization, idOf, readState, test, versionNow } from '../../support/crm-store.ts';
import type { CrmStore } from '../../support/crm-store.ts';

const invalid = (field: string, rule: string) => ({ status: 'rejected', reason: 'invalid', field, rule });

function setUp(crmStore: CrmStore) {
  const org = idOf(createOrganization(crmStore.store, 'Northwind Example Co', 'k-imm-org'));
  const engagement = idOf(createEngagement(crmStore.store, { organizationId: org, name: 'Store rebuild' }, 'k-imm-eng'));
  return { org, engagement };
}

describe('rows never change; every change is an event (US2)', () => {
  test('two stage changes are two events and the row stays as created', ({ crmStore }) => {
    const { engagement } = setUp(crmStore);
    const subject = { kind: 'engagement', id: engagement } as const;
    const before = crmStore.snapshot().engagement;
    expect(appendNow(crmStore.store, subject, 'k-imm-1', [{ type: 'stage_changed', data: { stage: 'contacted' } }])).toMatchObject({ status: 'accepted' });
    expect(appendNow(crmStore.store, subject, 'k-imm-2', [{ type: 'stage_changed', data: { stage: 'conversation' } }])).toMatchObject({ status: 'accepted' });
    expect(crmStore.store.read(subject).events.map((event) => event.type)).toEqual(['engagement_created', 'stage_changed', 'stage_changed']);
    expect(readState(crmStore.db, subject)).toMatchObject({ version: versionNow(crmStore.store, subject), state: { stage: 'conversation' } });
    expect(crmStore.snapshot().engagement).toEqual(before);
  });

  test('the same stage is no_change, and closed must use engagement_closed', ({ crmStore }) => {
    const { engagement } = setUp(crmStore);
    const subject = { kind: 'engagement', id: engagement } as const;
    expect(appendNow(crmStore.store, subject, 'k-imm-3', [{ type: 'stage_changed', data: { stage: 'identified' } }])).toEqual(
      invalid('events[0].data.stage', 'no_change'),
    );
    expect(appendNow(crmStore.store, subject, 'k-imm-4', [{ type: 'stage_changed', data: { stage: 'closed' } }])).toEqual(
      invalid('events[0].data.stage', 'use_engagement_closed'),
    );
    expect(appendNow(crmStore.store, subject, 'k-imm-5', [{ type: 'stage_changed', data: { stage: 'won' } }])).toEqual(
      invalid('events[0].data.stage', 'one_of: identified, contacted, conversation, proposal, active, waiting, paused, closed'),
    );
  });

  test('a new organization name shows on the read, and the row keeps the original', ({ crmStore }) => {
    const { org } = setUp(crmStore);
    const subject = { kind: 'organization', id: org } as const;
    expect(appendNow(crmStore.store, subject, 'k-imm-6', [{ type: 'organization_changed', data: { name: 'Northwind Example Group' } }])).toMatchObject({
      status: 'accepted',
    });
    expect(readState(crmStore.db, subject).state).toMatchObject({ name: 'Northwind Example Group' });
    expect(crmStore.snapshot().organization).toMatchObject([{ name: 'Northwind Example Co' }]);
    expect(appendNow(crmStore.store, subject, 'k-imm-7', [{ type: 'organization_changed', data: { name: ' ' } }])).toEqual(
      invalid('events[0].data.name', 'empty'),
    );
  });

  test('a contact change with no fields is empty_change; an engagement change of only its name shows it', ({ crmStore }) => {
    const { org, engagement } = setUp(crmStore);
    const contact = idOf(createContact(crmStore.store, org, 'Ana Example', 'k-imm-8'));
    expect(appendNow(crmStore.store, { kind: 'contact', id: contact }, 'k-imm-9', [{ type: 'contact_changed', data: {} }])).toEqual(
      invalid('events[0].data', 'empty_change'),
    );
    expect(appendNow(crmStore.store, { kind: 'engagement', id: engagement }, 'k-imm-10', [{ type: 'engagement_changed', data: {} }])).toEqual(
      invalid('events[0].data', 'empty_change'),
    );
    expect(
      appendNow(crmStore.store, { kind: 'engagement', id: engagement }, 'k-imm-11', [{ type: 'engagement_changed', data: { engagementType: 'retainer' } }]),
    ).toEqual(invalid('events[0].data.engagementType', 'one_of: scoped, ongoing'));
    appendNow(crmStore.store, { kind: 'engagement', id: engagement }, 'k-imm-12', [{ type: 'engagement_changed', data: { name: 'Store relaunch' } }]);
    expect(readState(crmStore.db, { kind: 'engagement', id: engagement }).state).toMatchObject({ name: 'Store relaunch', engagementType: 'scoped' });
  });

  test('a job move: the contact shows its new organization and keeps its link and channel', ({ crmStore }) => {
    const { org: first, engagement } = setUp(crmStore);
    const second = idOf(createOrganization(crmStore.store, 'Contoso Example Co', 'k-imm-13'));
    const contact = idOf(
      crmStore.store.append({
        subject: { kind: 'contact' },
        version: 0,
        idempotencyKey: 'k-imm-14',
        events: [
          { type: 'contact_created', data: { organizationId: first, name: 'Ana Example' } },
          { type: 'channel_added', data: { name: 'email', value: 'ana@example.com' } },
        ],
      }),
    );
    appendNow(crmStore.store, { kind: 'engagement', id: engagement }, 'k-imm-15', [
      { type: 'contact_linked', data: { contactId: contact, engagementRole: 'client' } },
    ]);
    const versions = () => [engagement, first, second].map((id, index) => versionNow(crmStore.store, { kind: index === 0 ? 'engagement' : 'organization', id }));
    const before = versions();
    const contactSubject = { kind: 'contact', id: contact } as const;
    const contactVersion = versionNow(crmStore.store, contactSubject);
    expect(appendNow(crmStore.store, contactSubject, 'k-imm-16', [{ type: 'contact_changed', data: { organizationId: second } }])).toMatchObject({
      status: 'accepted',
    });
    expect(readState(crmStore.db, contactSubject)).toMatchObject({
      state: { organizationId: second, organization: { organizationId: second, name: 'Contoso Example Co' } },
    });
    expect(versionNow(crmStore.store, contactSubject)).toBeGreaterThan(contactVersion);
    expect(versions()).toEqual(before);
    expect(readState(crmStore.db, { kind: 'organization', id: first }).state).toMatchObject({ contacts: [] });
    expect(readState(crmStore.db, { kind: 'organization', id: second }).state).toMatchObject({ contacts: [{ contactId: contact, name: 'Ana Example' }] });
    expect(crmStore.snapshot().contact).toMatchObject([{ id: contact, organization_id: first }]);
    expect(appendNow(crmStore.store, contactSubject, 'k-imm-17', [{ type: 'contact_changed', data: { organizationId: second } }])).toEqual(
      invalid('events[0].data.organizationId', 'no_change'),
    );
    expect(appendNow(crmStore.store, contactSubject, 'k-imm-18', [{ type: 'contact_changed', data: { organizationId: 'org_404' } }])).toEqual(
      invalid('events[0].data.organizationId', 'not_found'),
    );
  });

  test('a direct update or delete of any CRM table is refused', ({ crmStore }) => {
    const { org, engagement } = setUp(crmStore);
    const contact = idOf(createContact(crmStore.store, org, 'Ana Example', 'k-imm-19'));
    appendNow(crmStore.store, { kind: 'engagement', id: engagement }, 'k-imm-20', [
      { type: 'contact_linked', data: { contactId: contact, engagementRole: 'client' } },
      { type: 'channel_added', data: { name: 'email', value: 'team@example.com' } },
    ]);
    const before = crmStore.snapshot();
    for (const table of ['organization', 'contact', 'engagement', 'engagement_contact', 'channel']) {
      expect(() => crmStore.db.prepare(`UPDATE ${table} SET id = id`).run(), table).toThrow(`${table} is append-only`);
      expect(() => crmStore.db.prepare(`DELETE FROM ${table}`).run(), table).toThrow(`${table} is append-only`);
    }
    expect(crmStore.snapshot()).toEqual(before);
  });

  test('the operations are the generic three, add_engagement, the intent tools, which only build writes, and the reads', () => {
    expect(operations.map((operation) => operation.name)).toEqual([
      'append_events',
      'read_events',
      'read_subject',
      'add_engagement',
      'add_task',
      'change_task',
      'close_task',
      'drop_task',
      'add_note',
      'retire_note',
      'add_log_entry',
      'add_document',
      'change_document',
      'add_spend',
      'add_payment',
      'mark_channel_checked',
      'search',
      'standup',
      'engagement_brief',
      'acquisition_report',
    ]);
  });
});
