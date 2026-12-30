import { describe, expect } from 'vitest';
import type { AppendResult } from '../../../src/core/events/index.ts';
import { appendNow, createContact, createEngagement, createOrganization, idOf, readState, test, versionNow } from '../../support/crm-store.ts';
import type { CrmStore } from '../../support/crm-store.ts';

const invalid = (field: string, rule: string) => ({ status: 'rejected', reason: 'invalid', field, rule });
const stage = (value: string) => ({ type: 'stage_changed', data: { stage: value } });
const close = (closeReason: string) => ({ type: 'engagement_closed', data: { closeReason } });
const reopen = (value: string) => ({ type: 'engagement_reopened', data: { stage: value } });

function sequenceOf(result: AppendResult): number {
  if (result.status !== 'accepted') throw new Error(`expected accepted, got ${JSON.stringify(result)}`);
  return result.version;
}

function setUp(crmStore: CrmStore, data: Record<string, unknown> = {}) {
  const org = { kind: 'organization', id: idOf(createOrganization(crmStore.store, 'Northwind Example Co', 'k-cr-org')) } as const;
  const first = { kind: 'engagement', id: idOf(createEngagement(crmStore.store, { organizationId: org.id, name: 'Store rebuild', ...data }, 'k-cr-a')) } as const;
  const sibling = { kind: 'engagement', id: idOf(createEngagement(crmStore.store, { organizationId: org.id, name: 'Support' }, 'k-cr-b')) } as const;
  return { org, first, sibling };
}

describe('close, reopen, and the organization stays open (US5)', () => {
  test('closing one engagement leaves the organization and its sibling untouched', ({ crmStore }) => {
    const { org, first, sibling } = setUp(crmStore);
    const before = [versionNow(crmStore.store, org), versionNow(crmStore.store, sibling)];
    expect(appendNow(crmStore.store, first, 'k-cr-1', [close('no_response')])).toMatchObject({ status: 'accepted' });
    expect(readState(crmStore.db, first).state).toMatchObject({ stage: 'closed', closeReason: 'no_response' });
    expect([versionNow(crmStore.store, org), versionNow(crmStore.store, sibling)]).toEqual(before);
    const orgRead = readState(crmStore.db, org).state as Record<string, unknown>;
    expect(orgRead.stage).toBeUndefined();
    expect(orgRead.engagements).toEqual([
      { engagementId: first.id, name: 'Store rebuild', stage: 'closed', hasContract: false },
      { engagementId: sibling.id, name: 'Support', stage: 'identified', hasContract: false },
    ]);
  });

  test('close reason rules', ({ crmStore }) => {
    const { first } = setUp(crmStore);
    expect(appendNow(crmStore.store, first, 'k-cr-2', [{ type: 'engagement_closed', data: {} }])).toEqual(invalid('events[0].data.closeReason', 'missing'));
    expect(appendNow(crmStore.store, first, 'k-cr-3', [close('gone')])).toEqual(
      invalid('events[0].data.closeReason', 'one_of: completed, lost, disqualified, no_response'),
    );
    appendNow(crmStore.store, first, 'k-cr-4', [close('lost')]);
    expect(appendNow(crmStore.store, first, 'k-cr-5', [close('lost')])).toEqual(invalid('subject.id', 'already_closed'));
  });

  test('a lost prospect reopens, and the history keeps the close', ({ crmStore }) => {
    const { first } = setUp(crmStore);
    appendNow(crmStore.store, first, 'k-cr-6', [close('lost')]);
    expect(appendNow(crmStore.store, first, 'k-cr-7', [reopen('conversation')])).toMatchObject({ status: 'accepted' });
    expect(readState(crmStore.db, first).state).toMatchObject({ stage: 'conversation', closeReason: null, hasContract: false });
    expect(crmStore.store.read(first).events.map((event) => event.type)).toContain('engagement_closed');
  });

  test('an engagement that was active cannot reopen; one created active cannot either', ({ crmStore }) => {
    const { org, first } = setUp(crmStore);
    appendNow(crmStore.store, first, 'k-cr-8', [stage('active'), close('completed')]);
    expect(appendNow(crmStore.store, first, 'k-cr-9', [reopen('conversation')])).toEqual(invalid('subject.id', 'use_new_engagement'));
    const next = idOf(createEngagement(crmStore.store, { organizationId: org.id, name: 'Follow-on', earlierEngagementId: first.id }, 'k-cr-9b'));
    expect(readState(crmStore.db, first).state).toMatchObject({ laterEngagementIds: [next] });
    const created = { kind: 'engagement', id: idOf(createEngagement(crmStore.store, { organizationId: org.id, name: 'Retainer', stage: 'active' }, 'k-cr-10')) } as const;
    appendNow(crmStore.store, created, 'k-cr-11', [close('completed')]);
    expect(appendNow(crmStore.store, created, 'k-cr-12', [reopen('conversation')])).toEqual(invalid('subject.id', 'use_new_engagement'));
  });

  test('reopening an open engagement is not_closed, and a reopen to closed is one_of', ({ crmStore }) => {
    const { first } = setUp(crmStore);
    expect(appendNow(crmStore.store, first, 'k-cr-13', [reopen('conversation')])).toEqual(invalid('subject.id', 'not_closed'));
    appendNow(crmStore.store, first, 'k-cr-14', [close('lost')]);
    expect(appendNow(crmStore.store, first, 'k-cr-15', [reopen('closed')])).toEqual(
      invalid('events[0].data.stage', 'one_of: identified, contacted, conversation, proposal, active, waiting, paused'),
    );
  });

  test('voiding the only change to active removes the contract and lets a reopen succeed', ({ crmStore }) => {
    const { first } = setUp(crmStore);
    const active = sequenceOf(appendNow(crmStore.store, first, 'k-cr-16', [stage('active')]));
    appendNow(crmStore.store, first, 'k-cr-17', [close('lost')]);
    expect(appendNow(crmStore.store, first, 'k-cr-18', [{ type: 'event_voided', data: { reason: 'mistake' }, voids: active }])).toMatchObject({
      status: 'accepted',
    });
    expect(readState(crmStore.db, first).state).toMatchObject({ hasContract: false, stage: 'closed' });
    expect(appendNow(crmStore.store, first, 'k-cr-19', [reopen('proposal')])).toMatchObject({ status: 'accepted' });
  });

  test('voiding the close of a contract engagement opens it again', ({ crmStore }) => {
    const { first } = setUp(crmStore);
    appendNow(crmStore.store, first, 'k-cr-20', [stage('active')]);
    const closed = sequenceOf(appendNow(crmStore.store, first, 'k-cr-21', [close('completed')]));
    expect(appendNow(crmStore.store, first, 'k-cr-22', [{ type: 'event_voided', data: { reason: 'mistake' }, voids: closed }])).toMatchObject({
      status: 'accepted',
    });
    expect(readState(crmStore.db, first).state).toMatchObject({ stage: 'active', closeReason: null, hasContract: true });
  });

  test('a contract continues as a new engagement that cites it', ({ crmStore }) => {
    const { org, first } = setUp(crmStore);
    appendNow(crmStore.store, first, 'k-cr-23', [stage('active'), close('completed')]);
    const later = idOf(createEngagement(crmStore.store, { organizationId: org.id, name: 'Phase two', earlierEngagementId: first.id }, 'k-cr-24'));
    expect(readState(crmStore.db, first).state).toMatchObject({ laterEngagementIds: [later] });
    expect(readState(crmStore.db, { kind: 'engagement', id: later }).state).toMatchObject({ earlierEngagementId: first.id, laterEngagementIds: [] });
    expect(readState(crmStore.db, org).state).toMatchObject({
      engagements: [
        { engagementId: first.id, stage: 'closed', hasContract: true },
        { stage: 'identified', hasContract: false },
        { engagementId: later, stage: 'identified', hasContract: false },
      ],
    });
  });

  test('a closed engagement still receives a link and stays closed', ({ crmStore }) => {
    const { org, first } = setUp(crmStore);
    const contact = idOf(createContact(crmStore.store, org.id, 'Ana Example', 'k-cr-25'));
    appendNow(crmStore.store, first, 'k-cr-26', [close('lost')]);
    expect(appendNow(crmStore.store, first, 'k-cr-27', [{ type: 'contact_linked', data: { contactId: contact, engagementRole: 'client' } }])).toMatchObject({
      status: 'accepted',
    });
    expect(readState(crmStore.db, first).state).toMatchObject({ stage: 'closed', contacts: [{ contactId: contact }] });
  });
});
