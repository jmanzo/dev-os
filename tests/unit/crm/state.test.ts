import { describe, expect, test } from 'vitest';
import type { StoredEvent } from '../../../src/core/events/event-store.ts';
import type { Subject } from '../../../src/core/events/subject.ts';
import { foldContact, foldEngagement, foldOrganization } from '../../../src/core/crm/state.ts';
import type { ContactRow, EngagementRow, OrganizationRow } from '../../../src/core/crm/lookups.ts';

const organizationRow: OrganizationRow = { id: 'org_1', created_by: 1, name: 'Northwind Example Co' };
const contactRow: ContactRow = { id: 'con_2', created_by: 2, organization_id: 'org_1', name: 'Ana Example' };
const engagementRow: EngagementRow = {
  id: 'eng_3',
  created_by: 3,
  organization_id: 'org_1',
  name: 'Store rebuild',
  engagement_type: 'scoped',
  stage: 'identified',
  service_line: 'development',
  source: 'upwork',
  earlier_engagement_id: null,
  folder: null,
};

let next = 10;
function event(subject: Subject, type: string, data: Record<string, unknown> = {}, extra: Partial<StoredEvent> = {}): StoredEvent {
  next += 1;
  return { sequence: next, subject, type, data, storedAt: '2026-11-19T00:00:00.000Z', voids: null, voidedBy: null, ...extra };
}
const org = (type: string, data?: Record<string, unknown>, extra?: Partial<StoredEvent>) => event({ kind: 'organization', id: 'org_1' }, type, data, extra);
export const con = (type: string, data?: Record<string, unknown>, extra?: Partial<StoredEvent>) => event({ kind: 'contact', id: 'con_2' }, type, data, extra);
export const eng = (type: string, data?: Record<string, unknown>, extra?: Partial<StoredEvent>) => event({ kind: 'engagement', id: 'eng_3' }, type, data, extra);

describe('the fold starts from the row (US1)', () => {
  test('an organization', () => {
    expect(foldOrganization(organizationRow, [org('organization_created', { name: 'Northwind Example Co' })])).toEqual({
      id: 'org_1',
      name: 'Northwind Example Co',
      createdInError: false,
      website: null,
      domain: null,
      doNotContact: false,
      leads: [],
    });
  });

  test('a contact', () => {
    expect(foldContact(contactRow, [])).toEqual({
      id: 'con_2',
      name: 'Ana Example',
      organizationId: 'org_1',
      createdInError: false,
      channels: [],
    });
  });

  test('an engagement', () => {
    expect(foldEngagement(engagementRow, [])).toEqual({
      id: 'eng_3',
      organizationId: 'org_1',
      name: 'Store rebuild',
      engagementType: 'scoped',
      serviceLine: 'development',
      source: 'upwork',
      earlierEngagementId: null,
      stage: 'identified',
      closeReason: null,
      hasContract: false,
      recordedAt: '',
      becameActiveAt: null,
      givenContractDate: null,
      links: [],
      channels: [],
      mainChannel: null,
      folder: null,
      tasks: [],
      notesInForce: [],
      documents: [],
      logEntries: [],
      createdInError: false,
    });
  });

  test('an engagement created active has a contract', () => {
    expect(foldEngagement({ ...engagementRow, stage: 'active' }, []).hasContract).toBe(true);
  });

  test('voided events and voids are skipped', () => {
    const changed = org('organization_changed', { name: 'Wrong Name' }, { voidedBy: 99 });
    const voided = org('event_voided', { reason: 'mistake' }, { voids: changed.sequence });
    expect(foldOrganization(organizationRow, [changed, voided]).name).toBe('Northwind Example Co');
  });
});

describe('descriptive changes and stage changes (US2)', () => {
  test('organization_changed sets the name', () => {
    expect(foldOrganization(organizationRow, [org('organization_changed', { name: 'Northwind Example Group' })]).name).toBe('Northwind Example Group');
  });

  test('contact_changed sets the name, the organization, or both', () => {
    expect(foldContact(contactRow, [con('contact_changed', { name: 'Ana B. Example' })])).toMatchObject({ name: 'Ana B. Example', organizationId: 'org_1' });
    expect(foldContact(contactRow, [con('contact_changed', { organizationId: 'org_9' })])).toMatchObject({ name: 'Ana Example', organizationId: 'org_9' });
    expect(foldContact(contactRow, [con('contact_changed', { name: 'Ana C.', organizationId: 'org_9' })])).toMatchObject({ name: 'Ana C.', organizationId: 'org_9' });
  });

  test('engagement_changed sets each field it carries', () => {
    expect(foldEngagement(engagementRow, [eng('engagement_changed', { name: 'Store relaunch' })])).toMatchObject({ name: 'Store relaunch', source: 'upwork' });
    expect(foldEngagement(engagementRow, [eng('engagement_changed', { engagementType: 'ongoing' })]).engagementType).toBe('ongoing');
    expect(foldEngagement(engagementRow, [eng('engagement_changed', { serviceLine: 'cro' })]).serviceLine).toBe('cro');
    expect(foldEngagement(engagementRow, [eng('engagement_changed', { source: 'referido de ana' })]).source).toBe('referido de ana');
  });

  test('stage_changed sets the stage, and to active gives a contract', () => {
    expect(foldEngagement(engagementRow, [eng('stage_changed', { stage: 'contacted' })])).toMatchObject({ stage: 'contacted', hasContract: false });
    expect(foldEngagement(engagementRow, [eng('stage_changed', { stage: 'active' })])).toMatchObject({ stage: 'active', hasContract: true });
  });

  test('lenient: a stage_changed on a closed engagement reopens it', () => {
    const state = foldEngagement(engagementRow, [eng('engagement_closed', { closeReason: 'lost' }), eng('stage_changed', { stage: 'contacted' })]);
    expect(state).toMatchObject({ stage: 'contacted', closeReason: null });
  });
});

describe('links (US4)', () => {
  test('contact_linked, engagement_role_changed and contact_unlinked', () => {
    expect(foldEngagement(engagementRow, [eng('contact_linked', { contactId: 'con_2', engagementRole: 'client' })]).links).toEqual([
      { contactId: 'con_2', engagementRole: 'client' },
    ]);
    expect(
      foldEngagement(engagementRow, [
        eng('contact_linked', { contactId: 'con_2', engagementRole: 'client' }),
        eng('contact_linked', { contactId: 'con_5', engagementRole: 'third_party' }),
        eng('engagement_role_changed', { contactId: 'con_2', engagementRole: 'collaborator' }),
      ]).links,
    ).toEqual([
      { contactId: 'con_2', engagementRole: 'collaborator' },
      { contactId: 'con_5', engagementRole: 'third_party' },
    ]);
    expect(
      foldEngagement(engagementRow, [eng('contact_linked', { contactId: 'con_2', engagementRole: 'client' }), eng('contact_unlinked', { contactId: 'con_2' })]).links,
    ).toEqual([]);
  });

  test('lenient: unlinking or changing the role of a contact that is not linked does nothing', () => {
    expect(foldEngagement(engagementRow, [eng('contact_unlinked', { contactId: 'con_2' })]).links).toEqual([]);
    expect(foldEngagement(engagementRow, [eng('engagement_role_changed', { contactId: 'con_2', engagementRole: 'client' })]).links).toEqual([]);
  });
});

describe('close, reopen and the contract (US5)', () => {
  test('engagement_closed sets closed with its reason; engagement_reopened sets the stage and clears it', () => {
    expect(foldEngagement(engagementRow, [eng('engagement_closed', { closeReason: 'lost' })])).toMatchObject({ stage: 'closed', closeReason: 'lost' });
    expect(
      foldEngagement(engagementRow, [eng('engagement_closed', { closeReason: 'lost' }), eng('engagement_reopened', { stage: 'conversation' })]),
    ).toMatchObject({ stage: 'conversation', closeReason: null });
  });

  test('hasContract from the row, a stage change, or a reopen to active', () => {
    expect(foldEngagement({ ...engagementRow, stage: 'active' }, [eng('engagement_closed', { closeReason: 'completed' })]).hasContract).toBe(true);
    expect(foldEngagement(engagementRow, [eng('stage_changed', { stage: 'active' }), eng('stage_changed', { stage: 'paused' })]).hasContract).toBe(true);
    expect(
      foldEngagement(engagementRow, [eng('engagement_closed', { closeReason: 'lost' }), eng('engagement_reopened', { stage: 'active' })]).hasContract,
    ).toBe(true);
  });

  test('a void of the only change to active removes the contract', () => {
    const active = eng('stage_changed', { stage: 'active' }, { voidedBy: 99 });
    expect(foldEngagement(engagementRow, [active]).hasContract).toBe(false);
  });

  test('a void of a reopen to active leaves no contract', () => {
    const reopened = eng('engagement_reopened', { stage: 'active' }, { voidedBy: 99 });
    expect(foldEngagement(engagementRow, [eng('engagement_closed', { closeReason: 'lost' }), reopened]).hasContract).toBe(false);
  });

  test('lenient: a reopen of an open engagement sets the stage; a close of a closed one replaces the reason', () => {
    expect(foldEngagement(engagementRow, [eng('engagement_reopened', { stage: 'proposal' })]).stage).toBe('proposal');
    expect(
      foldEngagement(engagementRow, [eng('engagement_closed', { closeReason: 'lost' }), eng('engagement_closed', { closeReason: 'disqualified' })]).closeReason,
    ).toBe('disqualified');
  });
});

describe('waiting on is held by tasks (spec 005, R8)', () => {
  const linked = eng('contact_linked', { contactId: 'con_2', engagementRole: 'client' });

  test('waiting_on_set and waiting_on_cleared fold to no change, and a close clears nothing', () => {
    const plain = foldEngagement(engagementRow, [linked]);
    expect(foldEngagement(engagementRow, [linked, eng('waiting_on_set', { contactId: 'con_2' })])).toEqual(plain);
    expect(foldEngagement(engagementRow, [linked, eng('waiting_on_cleared')])).toEqual(plain);
    expect(foldEngagement(engagementRow, [linked, eng('waiting_on_set', { contactId: 'con_2' })])).not.toHaveProperty('waitingOn');
  });
});

describe('channels (US7)', () => {
  test('on a contact: added in order, changed, retired', () => {
    const email = con('channel_added', { name: 'email', value: 'ana@example.com' });
    const phone = con('channel_added', { name: 'whatsapp', value: '+1 555 0101' });
    const emailId = `chn_${String(email.sequence)}`;
    const phoneId = `chn_${String(phone.sequence)}`;
    expect(foldContact(contactRow, [email, phone, con('channel_changed', { channelId: emailId, value: 'ana.b@example.com' })]).channels).toEqual([
      { channelId: emailId, name: 'email', value: 'ana.b@example.com', accessHint: null, lastChecked: null },
      { channelId: phoneId, name: 'whatsapp', value: '+1 555 0101', accessHint: null, lastChecked: null },
    ]);
    expect(foldContact(contactRow, [email, phone, con('channel_retired', { channelId: emailId })]).channels).toEqual([
      { channelId: phoneId, name: 'whatsapp', value: '+1 555 0101', accessHint: null, lastChecked: null },
    ]);
  });

  test('on an engagement: the main channel', () => {
    const slack = eng('channel_added', { name: 'slack', value: 'northwind' });
    const id = `chn_${String(slack.sequence)}`;
    expect(foldEngagement(engagementRow, [slack]).mainChannel).toEqual({ channelId: id, name: 'slack', value: 'northwind', accessHint: null, lastChecked: null });
    expect(foldEngagement(engagementRow, [slack, eng('channel_retired', { channelId: id })]).mainChannel).toBeNull();
  });

  test('lenient: changing or retiring a retired channel does nothing', () => {
    const email = con('channel_added', { name: 'email', value: 'ana@example.com' });
    const id = `chn_${String(email.sequence)}`;
    const retired = con('channel_retired', { channelId: id });
    expect(foldContact(contactRow, [email, retired, con('channel_changed', { channelId: id, value: 'x' }), con('channel_retired', { channelId: id })]).channels).toEqual([]);
  });
});
