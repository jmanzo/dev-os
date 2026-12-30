import type { Results, Scenario, Step } from './scenario.ts';

type Kind = 'organization' | 'contact' | 'engagement' | 'source';
type Event = { type: string; data: Record<string, unknown>; voids?: number };
type Later<T> = T | ((results: Results) => T);

const subjectOf = (kind: Kind, id?: string) => (id === undefined ? { kind } : { kind, id });

function resolve<T>(value: Later<T>, results: Results): T {
  return typeof value === 'function' ? (value as (results: Results) => T)(results) : value;
}

export function invalid(field: string, rule: string, extra: Record<string, unknown> = {}) {
  return { status: 'rejected', reason: 'invalid', field, rule, ...extra };
}

export function versionOf(results: Results, name: string): number {
  const result = results[name] as { version?: number } | undefined;
  if (result?.version === undefined) throw new Error(`no version in result ${name}`);
  return result.version;
}

export function create(kind: Kind, key: string, events: Event[], expect: Step['expect'], as?: string): Step {
  return { call: 'append_events', input: { subject: subjectOf(kind), version: 0, idempotencyKey: key, events }, expect, ...(as === undefined ? {} : { as }) };
}

export function write(
  kind: Kind,
  id: string,
  version: Later<number>,
  key: string,
  events: Later<Event[]>,
  expect: Step['expect'],
  as?: string,
): Step {
  return {
    call: 'append_events',
    input: (results: Results) => ({
      subject: subjectOf(kind, id),
      version: resolve(version, results),
      idempotencyKey: key,
      events: resolve(events, results),
    }),
    expect,
    ...(as === undefined ? {} : { as }),
  };
}

export function read(kind: Kind, id: string, expect: Step['expect'], as?: string): Step {
  return { call: 'read_subject', input: { subject: { kind, id } }, expect, ...(as === undefined ? {} : { as }) };
}

export function history(kind: Kind, id: string, expect: Step['expect']): Step {
  return { call: 'read_events', input: { subject: { kind, id } }, expect };
}

const accepted = { status: 'accepted' };
const organization = (name = 'Northwind Example Co') => ({ type: 'organization_created', data: { name } });
const contact = (organizationId: string, name = 'Ana Example') => ({ type: 'contact_created', data: { organizationId, name } });
const engagement = (data: Record<string, unknown>) => ({
  type: 'engagement_created',
  data: { organizationId: 'org_1', name: 'Store rebuild', engagementType: 'scoped', ...data },
});

const linked = (contactId: string, engagementRole: string) => ({ type: 'contact_linked', data: { contactId, engagementRole } });
const roleChanged = (contactId: string, engagementRole: string) => ({ type: 'engagement_role_changed', data: { contactId, engagementRole } });
const unlinked = (contactId: string) => ({ type: 'contact_unlinked', data: { contactId } });
const twoEngagements = (key: string): Step[] => [
  create('organization', `${key}-org`, [organization()], accepted),
  create('contact', `${key}-con`, [contact('org_1')], accepted),
  create('engagement', `${key}-a`, [engagement({})], { status: 'accepted', events: [{ subject: { id: 'eng_3' } }] }),
  create('engagement', `${key}-b`, [engagement({ name: 'Support' })], { status: 'accepted', events: [{ subject: { id: 'eng_4' } }] }),
];
const closed = (closeReason: string) => ({ type: 'engagement_closed', data: { closeReason } });
const reopened = (value: string) => ({ type: 'engagement_reopened', data: { stage: value } });
const siblings = (key: string): Step[] => [
  ...orgAndEngagement(key),
  create('engagement', `${key}-sibling`, [engagement({ name: 'Support' })], { status: 'accepted', events: [{ subject: { id: 'eng_3' } }] }),
];
const waitOn = (contactId: string) => ({ type: 'waiting_on_set', data: { contactId } });
const waitCleared = { type: 'waiting_on_cleared', data: {} };
const waitingTask = (contactId: string) => ({ type: 'task_added', data: { title: 'Get the logo', waitingOn: contactId } });
const linkedEngagement = (key: string): Step[] => [
  create('organization', `${key}-org`, [organization()], accepted),
  create('contact', `${key}-ana`, [contact('org_1')], accepted),
  create('engagement', `${key}-eng`, [engagement({}), linked('con_2', 'client')], { status: 'accepted', version: 4, events: [{ subject: { id: 'eng_3' } }, {}] }),
];
const channel = (name: string, value: string) => ({ type: 'channel_added', data: { name, value } });
const channelChanged = (channelId: string, value: string) => ({ type: 'channel_changed', data: { channelId, value } });
const channelRetired = (channelId: string) => ({ type: 'channel_retired', data: { channelId } });
const marked = { type: 'created_in_error', data: { reason: 'duplicate' } };
const voided = (sequence: number) => ({ type: 'event_voided', data: { reason: 'mistake' }, voids: sequence });
const stage = (value: string) => ({ type: 'stage_changed', data: { stage: value } });
const renamed = { type: 'engagement_changed', data: { name: 'Store rebuild (batched)' } };
const orgAndEngagement = (key: string): Step[] => [
  create('organization', `${key}-org`, [organization()], accepted),
  create('engagement', `${key}-eng`, [engagement({})], { status: 'accepted', events: [{ subject: { id: 'eng_2' } }] }, 'engagement'),
];

export const crmScenarios: Scenario[] = [
  {
    name: 'create organization, contact and engagement, then read each',
    domain: 'crm',
    steps: [
      create('organization', 'k-c1-1', [organization()], { status: 'accepted', version: 1, events: [{ subject: { kind: 'organization', id: 'org_1' } }] }),
      create('contact', 'k-c1-2', [contact('org_1')], { status: 'accepted', version: 2, events: [{ subject: { kind: 'contact', id: 'con_2' } }] }),
      create('engagement', 'k-c1-3', [engagement({ source: 'upwork' })], {
        status: 'accepted',
        version: 3,
        events: [{ subject: { kind: 'engagement', id: 'eng_3' } }],
      }),
      read('organization', 'org_1', {
        status: 'ok',
        version: 1,
        state: {
          name: 'Northwind Example Co',
          engagements: [{ engagementId: 'eng_3', name: 'Store rebuild', stage: 'identified', hasContract: false }],
          contacts: [{ contactId: 'con_2', name: 'Ana Example' }],
        },
      }),
      read('contact', 'con_2', { status: 'ok', version: 2, state: { name: 'Ana Example', organization: { organizationId: 'org_1', name: 'Northwind Example Co' } } }),
      read('engagement', 'eng_3', { status: 'ok', version: 3, state: { stage: 'identified', source: 'upwork', hasContract: false } }),
    ],
  },
  {
    name: 'creation retry returns the same ID',
    domain: 'crm',
    steps: [
      create('organization', 'k-c2-1', [organization()], accepted, 'first'),
      create('organization', 'k-c2-1', [organization()], (r) => ({ ...r.first })),
      create('organization', 'k-c2-1', [organization('Contoso Example Co')], { status: 'rejected', reason: 'key_conflict' }),
      history('organization', 'org_1', { status: 'ok', version: 1, events: [{ sequence: 1 }] }),
    ],
  },
  {
    name: 'creation with an unknown organization is not_found',
    domain: 'crm',
    steps: [
      create('contact', 'k-c3-1', [contact('org_404')], invalid('events[0].data.organizationId', 'not_found')),
      create('organization', 'k-c3-2', [organization('')], invalid('events[0].data.name', 'empty')),
      create('organization', 'k-c3-3', [organization()], accepted),
      create('engagement', 'k-c3-4', [engagement({ stage: 'closed' })], invalid('events[0].data.stage', 'one_of: identified, contacted, conversation, proposal, active, waiting, paused')),
      create('engagement', 'k-c3-5', [engagement({ earlierEngagementId: 'eng_404' })], invalid('events[0].data.earlierEngagementId', 'not_found')),
      create('organization', 'k-c3-6', [organization('Contoso Example Co')], accepted),
      create('engagement', 'k-c3-7', [engagement({ organizationId: 'org_2' })], accepted),
      create('engagement', 'k-c3-8', [engagement({ earlierEngagementId: 'eng_3' })], invalid('events[0].data.earlierEngagementId', 'other_organization')),
      write('engagement', 'eng_999', 0, 'k-c3-9', [{ type: 'stage_changed', data: { stage: 'contacted' } }], invalid('subject.id', 'not_found')),
    ],
  },
  {
    name: 'read_subject rejections',
    domain: 'crm',
    steps: [
      { call: 'read_subject', input: {}, expect: invalid('subject', 'not_object') },
      { call: 'read_subject', input: { subject: { kind: 'widget', id: 'org_1' } }, expect: invalid('subject.kind', 'wrong_kind') },
      { call: 'read_subject', input: { subject: { kind: 'agent', id: 'agt_1' } }, expect: invalid('subject.kind', 'wrong_kind') },
      { call: 'read_events', input: { subject: { kind: 'agent', id: 'agt_1' } }, expect: invalid('subject.kind', 'wrong_kind') },
      {
        call: 'append_events',
        input: { subject: { kind: 'agent', id: 'agt_1' }, version: 0, idempotencyKey: 'k-agent-1', events: [{ type: 'event_voided', data: { reason: 'x' }, voids: 1 }] },
        expect: invalid('subject.kind', 'wrong_kind'),
      },
      { call: 'read_subject', input: { subject: { kind: 'contact', id: '' } }, expect: invalid('subject.id', 'wrong_kind') },
      read('contact', 'con_404', invalid('subject.id', 'not_found')),
    ],
  },
  {
    name: 'stage changes are events and the row stays',
    domain: 'crm',
    steps: [
      ...orgAndEngagement('k-c5'),
      write('engagement', 'eng_2', 2, 'k-c5-1', [stage('contacted')], { status: 'accepted', version: 3 }),
      write('engagement', 'eng_2', 3, 'k-c5-2', [stage('conversation')], { status: 'accepted', version: 4 }),
      read('engagement', 'eng_2', { status: 'ok', version: 4, state: { stage: 'conversation' } }),
      history('engagement', 'eng_2', { status: 'ok', events: [{ type: 'engagement_created' }, { type: 'stage_changed' }, { type: 'stage_changed' }] }),
      write('engagement', 'eng_2', 4, 'k-c5-3', [{ type: 'engagement_changed', data: { name: 'Store relaunch' } }], accepted),
      read('engagement', 'eng_2', { status: 'ok', version: 5, state: { name: 'Store relaunch', stage: 'conversation' } }),
      write('organization', 'org_1', 1, 'k-c5-4', [{ type: 'organization_changed', data: { name: 'Northwind Example Group' } }], accepted),
      read('organization', 'org_1', { status: 'ok', version: 6, state: { name: 'Northwind Example Group' } }),
    ],
  },
  {
    name: 'a contact moves to another organization and keeps its links',
    domain: 'crm',
    steps: [
      create('organization', 'k-c6-1', [organization()], accepted),
      create('organization', 'k-c6-2', [organization('Contoso Example Co')], accepted),
      create('contact', 'k-c6-3', [contact('org_1')], { status: 'accepted', events: [{ subject: { id: 'con_3' } }] }),
      create('engagement', 'k-c6-4', [engagement({}), { type: 'contact_linked', data: { contactId: 'con_3', engagementRole: 'client' } }], {
        status: 'accepted',
        version: 5,
      }),
      write('contact', 'con_3', 3, 'k-c6-5', [{ type: 'contact_changed', data: { organizationId: 'org_2' } }], { status: 'accepted', version: 6 }),
      read('contact', 'con_3', { status: 'ok', version: 6, state: { organizationId: 'org_2', organization: { organizationId: 'org_2', name: 'Contoso Example Co' } } }),
      read('organization', 'org_1', { status: 'ok', version: 1, state: { contacts: [] } }),
      read('organization', 'org_2', { status: 'ok', version: 2, state: { contacts: [{ contactId: 'con_3', name: 'Ana Example' }] } }),
      read('engagement', 'eng_4', { status: 'ok', version: 5 }),
      write('contact', 'con_3', 6, 'k-c6-6', [{ type: 'contact_changed', data: { organizationId: 'org_2' } }], invalid('events[0].data.organizationId', 'no_change')),
    ],
  },
  {
    name: 'stage rules: no_change and use_engagement_closed',
    domain: 'crm',
    steps: [
      ...orgAndEngagement('k-c7'),
      write('engagement', 'eng_2', 2, 'k-c7-1', [stage('identified')], invalid('events[0].data.stage', 'no_change')),
      write('engagement', 'eng_2', 2, 'k-c7-2', [stage('closed')], invalid('events[0].data.stage', 'use_engagement_closed')),
      write('engagement', 'eng_2', 2, 'k-c7-3', [stage('contacted'), stage('contacted')], invalid('events[1].data.stage', 'no_change')),
      history('engagement', 'eng_2', { status: 'ok', version: 2 }),
    ],
  },
  {
    name: 'a change with no fields is empty_change',
    domain: 'crm',
    steps: [
      ...orgAndEngagement('k-c8'),
      write('engagement', 'eng_2', 2, 'k-c8-1', [{ type: 'engagement_changed', data: {} }], invalid('events[0].data', 'empty_change')),
      create('contact', 'k-c8-2', [contact('org_1')], accepted),
      write('contact', 'con_3', 3, 'k-c8-3', [{ type: 'contact_changed', data: {} }], invalid('events[0].data', 'empty_change')),
    ],
  },
  {
    name: 'a stale stage change returns the current state',
    domain: 'crm',
    steps: [
      ...orgAndEngagement('k-c9'),
      write('engagement', 'eng_2', 2, 'k-c9-1', [stage('contacted')], accepted, 'moved'),
      write('engagement', 'eng_2', 2, 'k-c9-2', [stage('proposal')], (r) => ({
        status: 'rejected',
        reason: 'stale',
        version: versionOf(r, 'moved'),
        events: (r.moved as { events: unknown[] }).events,
        more: false,
      })),
      read('engagement', 'eng_2', { status: 'ok', version: 3, state: { stage: 'contacted' } }),
    ],
  },
  {
    name: 'a void recomputes the stage and the voided event stays visible',
    domain: 'crm',
    steps: [
      ...orgAndEngagement('k-c10'),
      write('engagement', 'eng_2', 2, 'k-c10-1', [stage('contacted')], { status: 'accepted', version: 3 }),
      write('engagement', 'eng_2', 3, 'k-c10-2', [stage('proposal')], { status: 'accepted', version: 4 }),
      write('engagement', 'eng_2', 4, 'k-c10-3', [voided(4)], { status: 'accepted', version: 5 }),
      read('engagement', 'eng_2', { status: 'ok', version: 5, state: { stage: 'contacted' } }),
      history('engagement', 'eng_2', { status: 'ok', events: [{ sequence: 2 }, { sequence: 3 }, { sequence: 4, voidedBy: 5 }, { sequence: 5, voids: 4 }] }),
    ],
  },
  {
    name: 'a creation event cannot be voided',
    domain: 'crm',
    steps: [
      ...orgAndEngagement('k-c11'),
      write('engagement', 'eng_2', 2, 'k-c11-1', [voided(2)], invalid('events[0].voids', 'creation_not_voidable')),
      write('organization', 'org_1', 1, 'k-c11-2', [voided(1)], invalid('events[0].voids', 'creation_not_voidable')),
      history('engagement', 'eng_2', { status: 'ok', version: 2 }),
    ],
  },
  {
    name: 'one contact, two engagements, two roles',
    domain: 'crm',
    steps: [
      ...twoEngagements('k-c12'),
      write('engagement', 'eng_3', 3, 'k-c12-1', [linked('con_2', 'client')], { status: 'accepted', version: 5 }),
      write('engagement', 'eng_4', 4, 'k-c12-2', [linked('con_2', 'collaborator')], { status: 'accepted', version: 6 }),
      read('engagement', 'eng_3', { status: 'ok', version: 5, state: { contacts: [{ contactId: 'con_2', name: 'Ana Example', engagementRole: 'client' }] } }),
      read('engagement', 'eng_4', { status: 'ok', version: 6, state: { contacts: [{ contactId: 'con_2', name: 'Ana Example', engagementRole: 'collaborator' }] } }),
      read('contact', 'con_2', {
        status: 'ok',
        version: 2,
        state: {
          engagements: [
            { engagementId: 'eng_3', name: 'Store rebuild', stage: 'identified', engagementRole: 'client' },
            { engagementId: 'eng_4', name: 'Support', stage: 'identified', engagementRole: 'collaborator' },
          ],
        },
      }),
      write('engagement', 'eng_3', 5, 'k-c12-3', [roleChanged('con_2', 'third_party')], { status: 'accepted', version: 7 }),
      read('engagement', 'eng_4', { status: 'ok', version: 6 }),
      read('contact', 'con_2', { status: 'ok', version: 2, state: { engagements: [{ engagementRole: 'third_party' }, { engagementRole: 'collaborator' }] } }),
    ],
  },
  {
    name: 'linking a linked contact is already_linked',
    domain: 'crm',
    steps: [
      ...twoEngagements('k-c13'),
      write('engagement', 'eng_3', 3, 'k-c13-1', [linked('con_2', 'client')], accepted),
      write('engagement', 'eng_3', 5, 'k-c13-2', [linked('con_2', 'collaborator')], invalid('events[0].data.contactId', 'already_linked')),
      write('engagement', 'eng_3', 5, 'k-c13-3', [linked('con_404', 'client')], invalid('events[0].data.contactId', 'not_found')),
    ],
  },
  {
    name: 'changing or removing an unlinked contact is not_linked',
    domain: 'crm',
    steps: [
      ...twoEngagements('k-c14'),
      write('engagement', 'eng_3', 3, 'k-c14-1', [roleChanged('con_2', 'client')], invalid('events[0].data.contactId', 'not_linked')),
      write('engagement', 'eng_3', 3, 'k-c14-2', [unlinked('con_2')], invalid('events[0].data.contactId', 'not_linked')),
    ],
  },
  {
    name: 'an unknown engagement role is one_of',
    domain: 'crm',
    steps: [
      ...twoEngagements('k-c15'),
      write('engagement', 'eng_3', 3, 'k-c15-1', [linked('con_2', 'owner')], invalid('events[0].data.engagementRole', 'one_of: client, collaborator, third_party')),
    ],
  },
  {
    name: 'the same role again is no_change',
    domain: 'crm',
    steps: [
      ...twoEngagements('k-c16'),
      write('engagement', 'eng_3', 3, 'k-c16-1', [linked('con_2', 'client')], accepted),
      write('engagement', 'eng_3', 5, 'k-c16-2', [roleChanged('con_2', 'client')], invalid('events[0].data.engagementRole', 'no_change')),
    ],
  },
  {
    name: 'a void that would link a contact twice is duplicate_link',
    domain: 'crm',
    steps: [
      ...twoEngagements('k-c17'),
      write('engagement', 'eng_3', 3, 'k-c17-1', [linked('con_2', 'client')], { status: 'accepted', version: 5 }),
      write('engagement', 'eng_3', 5, 'k-c17-2', [unlinked('con_2')], { status: 'accepted', version: 6 }),
      write('engagement', 'eng_3', 6, 'k-c17-3', [linked('con_2', 'collaborator')], { status: 'accepted', version: 7 }),
      write('engagement', 'eng_3', 7, 'k-c17-4', [voided(6)], invalid('events[0].voids', 'duplicate_link')),
      read('engagement', 'eng_3', { status: 'ok', version: 7, state: { contacts: [{ contactId: 'con_2', engagementRole: 'collaborator' }] } }),
    ],
  },
  {
    name: 'closing one engagement leaves the organization and the other engagement untouched',
    domain: 'crm',
    steps: [
      ...siblings('k-c18'),
      write('engagement', 'eng_2', 2, 'k-c18-1', [closed('no_response')], { status: 'accepted', version: 4 }),
      read('engagement', 'eng_2', { status: 'ok', version: 4, state: { stage: 'closed', closeReason: 'no_response' } }),
      read('engagement', 'eng_3', { status: 'ok', version: 3, state: { stage: 'identified' } }),
      read('organization', 'org_1', {
        status: 'ok',
        version: 1,
        state: {
          engagements: [
            { engagementId: 'eng_2', name: 'Store rebuild', stage: 'closed', hasContract: false },
            { engagementId: 'eng_3', name: 'Support', stage: 'identified', hasContract: false },
          ],
        },
      }),
    ],
  },
  {
    name: 'a lost prospect reopens',
    domain: 'crm',
    steps: [
      ...orgAndEngagement('k-c19'),
      write('engagement', 'eng_2', 2, 'k-c19-1', [closed('lost')], { status: 'accepted', version: 3 }),
      write('engagement', 'eng_2', 3, 'k-c19-2', [reopened('conversation')], { status: 'accepted', version: 4 }),
      read('engagement', 'eng_2', { status: 'ok', version: 4, state: { stage: 'conversation', closeReason: null, hasContract: false } }),
      history('engagement', 'eng_2', { status: 'ok', events: [{ type: 'engagement_created' }, { type: 'engagement_closed' }, { type: 'engagement_reopened' }] }),
    ],
  },
  {
    name: 'a completed contract cannot reopen, and continues as a new engagement',
    domain: 'crm',
    steps: [
      ...orgAndEngagement('k-c20'),
      write('engagement', 'eng_2', 2, 'k-c20-1', [stage('active'), closed('completed')], { status: 'accepted', version: 4 }),
      write('engagement', 'eng_2', 4, 'k-c20-2', [reopened('conversation')], invalid('subject.id', 'use_new_engagement')),
      create('engagement', 'k-c20-3', [engagement({ name: 'Phase two', earlierEngagementId: 'eng_2' })], { status: 'accepted', events: [{ subject: { id: 'eng_5' } }] }),
      read('engagement', 'eng_2', { status: 'ok', version: 4, state: { stage: 'closed', hasContract: true, laterEngagementIds: ['eng_5'] } }),
      read('engagement', 'eng_5', { status: 'ok', version: 5, state: { earlierEngagementId: 'eng_2', laterEngagementIds: [] } }),
    ],
  },
  {
    name: 'closing a closed engagement is already_closed',
    domain: 'crm',
    steps: [
      ...orgAndEngagement('k-c21'),
      write('engagement', 'eng_2', 2, 'k-c21-1', [closed('lost')], accepted),
      write('engagement', 'eng_2', 3, 'k-c21-2', [closed('disqualified')], invalid('subject.id', 'already_closed')),
      write('engagement', 'eng_2', 3, 'k-c21-3', [stage('contacted')], invalid('events[0].data.stage', 'use_engagement_reopened')),
    ],
  },
  {
    name: 'reopening an open engagement is not_closed',
    domain: 'crm',
    steps: [...orgAndEngagement('k-c22'), write('engagement', 'eng_2', 2, 'k-c22-1', [reopened('contacted')], invalid('subject.id', 'not_closed'))],
  },
  {
    name: 'an unknown close reason is one_of',
    domain: 'crm',
    steps: [
      ...orgAndEngagement('k-c23'),
      write('engagement', 'eng_2', 2, 'k-c23-1', [closed('gone')], invalid('events[0].data.closeReason', 'one_of: completed, lost, disqualified, no_response')),
      write('engagement', 'eng_2', 2, 'k-c23-2', [{ type: 'engagement_closed', data: {} }], invalid('events[0].data.closeReason', 'missing')),
    ],
  },
  {
    name: 'the engagement-level waiting on is refused: use_change_task',
    domain: 'crm',
    steps: [
      ...linkedEngagement('k-c24'),
      write('engagement', 'eng_3', 4, 'k-c24-1', [waitOn('con_2')], invalid('events[0].type', 'use_change_task')),
      write('engagement', 'eng_3', 4, 'k-c24-2', [waitCleared], invalid('events[0].type', 'use_change_task')),
    ],
  },
  {
    name: 'closing an engagement leaves its open tasks open',
    domain: 'crm',
    steps: [
      ...linkedEngagement('k-c29'),
      write('engagement', 'eng_3', 4, 'k-c29-1', [waitingTask('con_2'), closed('no_response')], { status: 'accepted', version: 6 }),
      read('engagement', 'eng_3', { status: 'ok', version: 6, state: { stage: 'closed', openTasks: [{ taskId: 'tsk_5', waitingOn: { contactId: 'con_2', name: 'Ana Example' } }] } }),
    ],
  },
  {
    name: 'contact channels: add, change, retire',
    domain: 'crm',
    steps: [
      create('organization', 'k-c30-1', [organization()], accepted),
      create('contact', 'k-c30-2', [contact('org_1'), channel('email', 'ana@example.com'), channel('whatsapp', '+1 555 0101')], { status: 'accepted', version: 4 }),
      read('contact', 'con_2', {
        status: 'ok',
        version: 4,
        state: { channels: [{ channelId: 'chn_3', name: 'email', value: 'ana@example.com' }, { channelId: 'chn_4', name: 'whatsapp', value: '+1 555 0101' }] },
      }),
      write('contact', 'con_2', 4, 'k-c30-3', [channelChanged('chn_4', '+1 555 0102'), channelRetired('chn_3')], { status: 'accepted', version: 6 }),
      read('contact', 'con_2', { status: 'ok', version: 6, state: { channels: [{ channelId: 'chn_4', name: 'whatsapp', value: '+1 555 0102' }] } }),
      write('contact', 'con_2', 6, 'k-c30-4', [channelChanged('chn_4', '+1 555 0102')], invalid('events[0].data.value', 'no_change')),
      write('contact', 'con_2', 6, 'k-c30-5', [channel('', 'x')], invalid('events[0].data.name', 'empty')),
    ],
  },
  {
    name: "replace an engagement's main channel in one write",
    domain: 'crm',
    steps: [
      ...orgAndEngagement('k-c31'),
      write('engagement', 'eng_2', 2, 'k-c31-1', [channel('slack', 'northwind-store')], { status: 'accepted', version: 3 }),
      read('engagement', 'eng_2', { status: 'ok', state: { mainChannel: { channelId: 'chn_3', name: 'slack', value: 'northwind-store' } } }),
      write('engagement', 'eng_2', 3, 'k-c31-2', [channelRetired('chn_3'), channel('email', 'team@example.com')], { status: 'accepted', version: 5 }),
      read('engagement', 'eng_2', { status: 'ok', version: 5, state: { mainChannel: { channelId: 'chn_5', name: 'email', value: 'team@example.com' } } }),
    ],
  },
  {
    name: 'a second main channel is main_channel_exists',
    domain: 'crm',
    steps: [
      ...orgAndEngagement('k-c32'),
      write('engagement', 'eng_2', 2, 'k-c32-1', [channel('slack', 'northwind-store')], { status: 'accepted', version: 3 }),
      write('engagement', 'eng_2', 3, 'k-c32-2', [channel('email', 'team@example.com')], invalid('events[0].data.name', 'main_channel_exists')),
      write('engagement', 'eng_2', 3, 'k-c32-3', [channelRetired('chn_3')], { status: 'accepted', version: 4 }),
      write('engagement', 'eng_2', 4, 'k-c32-4', [channel('email', 'team@example.com')], { status: 'accepted', version: 5 }),
      write('engagement', 'eng_2', 5, 'k-c32-5', [voided(4)], invalid('events[0].voids', 'main_channel_exists')),
    ],
  },
  {
    name: 'the same name and value is duplicate_channel',
    domain: 'crm',
    steps: [
      create('organization', 'k-c33-1', [organization()], accepted),
      create('contact', 'k-c33-2', [contact('org_1'), channel('email', 'ana@example.com')], { status: 'accepted', version: 3 }),
      write('contact', 'con_2', 3, 'k-c33-3', [channel('email', 'ana@example.com')], invalid('events[0].data.value', 'duplicate_channel')),
      write('contact', 'con_2', 3, 'k-c33-4', [channelRetired('chn_3')], { status: 'accepted', version: 4 }),
      write('contact', 'con_2', 4, 'k-c33-5', [channel('email', 'ana@example.com')], { status: 'accepted', version: 5 }),
      write('contact', 'con_2', 5, 'k-c33-6', [voided(4)], invalid('events[0].voids', 'duplicate_channel')),
      write('contact', 'con_2', 5, 'k-c33-7', [channel('email', 'ana.b@example.com')], { status: 'accepted', version: 6 }),
      write('contact', 'con_2', 6, 'k-c33-8', [channelChanged('chn_6', 'ana@example.com')], invalid('events[0].data.value', 'duplicate_channel')),
    ],
  },
  {
    name: 'a retired or foreign channel is channel_not_found',
    domain: 'crm',
    steps: [
      ...orgAndEngagement('k-c34'),
      create('contact', 'k-c34-1', [contact('org_1'), channel('email', 'ana@example.com')], { status: 'accepted', version: 4 }),
      write('engagement', 'eng_2', 2, 'k-c34-2', [channelChanged('chn_4', 'x@example.com')], invalid('events[0].data.channelId', 'channel_not_found')),
      write('contact', 'con_3', 4, 'k-c34-3', [channelRetired('chn_4')], { status: 'accepted', version: 5 }),
      write('contact', 'con_3', 5, 'k-c34-4', [channelRetired('chn_4')], invalid('events[0].data.channelId', 'channel_not_found')),
    ],
  },
  {
    name: 'a source is stored lowercase',
    domain: 'crm',
    steps: [
      create('organization', 'k-c35-1', [organization()], accepted),
      create('engagement', 'k-c35-2', [engagement({ source: 'Upwork', serviceLine: ' Development ' })], {
        status: 'accepted',
        events: [{ data: { source: 'upwork', serviceLine: 'development' } }],
      }),
      read('engagement', 'eng_2', { status: 'ok', state: { source: 'upwork', serviceLine: 'development' } }),
      create('engagement', 'k-c35-3', [engagement({ source: 'UPWORK' })], accepted),
    ],
  },
  {
    name: 'a near match is rejected with candidates, then accepted with confirmNewSource',
    domain: 'crm',
    steps: [
      create('organization', 'k-c36-1', [organization()], accepted),
      create('engagement', 'k-c36-2', [engagement({ source: 'upwork' })], accepted),
      create('engagement', 'k-c36-3', [engagement({ source: 'up work' })], invalid('events[0].data.source', 'near_match', { nearMatches: ['upwork'] })),
      create('engagement', 'k-c36-4', [engagement({ source: 'up work', confirmNewSource: true })], { status: 'accepted', events: [{ subject: { id: 'eng_3' } }] }),
      write('engagement', 'eng_2', 2, 'k-c36-5', [{ type: 'engagement_changed', data: { source: 'Up-Work' } }], invalid('events[0].data.source', 'near_match', { nearMatches: ['up work', 'upwork'] })),
    ],
  },
  {
    name: 'a channel name near match',
    domain: 'crm',
    steps: [
      create('organization', 'k-c37-1', [organization()], accepted),
      create('contact', 'k-c37-2', [contact('org_1'), channel('WhatsApp', '+1 555 0101')], { status: 'accepted', version: 3, events: [{}, { data: { name: 'whatsapp' } }] }),
      write('contact', 'con_2', 3, 'k-c37-3', [channel('whats app', '+1 555 0102')], invalid('events[0].data.name', 'near_match', { nearMatches: ['whatsapp'] })),
      write('contact', 'con_2', 3, 'k-c37-4', [{ type: 'channel_added', data: { name: 'whats app', value: '+1 555 0102', confirmNew: true } }], { status: 'accepted', version: 4 }),
    ],
  },
  {
    name: 'mark a duplicate engagement and restore it',
    domain: 'crm',
    steps: [
      ...siblings('k-c38'),
      write('engagement', 'eng_3', 3, 'k-c38-0', [marked, stage('contacted')], invalid('subject.id', 'created_in_error')),
      write('engagement', 'eng_3', 3, 'k-c38-1', [marked], { status: 'accepted', version: 4 }),
      read('engagement', 'eng_3', { status: 'ok', version: 4, state: { createdInError: true } }),
      read('organization', 'org_1', { status: 'ok', state: { engagements: [{ engagementId: 'eng_2' }] } }),
      write('engagement', 'eng_3', 4, 'k-c38-2', [stage('contacted')], invalid('subject.id', 'created_in_error')),
      write('engagement', 'eng_3', 4, 'k-c38-3', [voided(4)], { status: 'accepted', version: 5 }),
      read('organization', 'org_1', { status: 'ok', state: { engagements: [{ engagementId: 'eng_2' }, { engagementId: 'eng_3' }] } }),
      write('engagement', 'eng_3', 5, 'k-c38-4', [stage('contacted')], { status: 'accepted', version: 6 }),
      write('engagement', 'eng_3', 6, 'k-c38-5', [marked, voided(6)], invalid('subject.id', 'created_in_error')),
      read('engagement', 'eng_3', { status: 'ok', version: 6, state: { createdInError: false, stage: 'contacted' } }),
    ],
  },
  {
    name: 'an organization with records cannot be marked',
    domain: 'crm',
    steps: [
      ...orgAndEngagement('k-c39'),
      create('contact', 'k-c39-1', [contact('org_1')], accepted),
      write('organization', 'org_1', 1, 'k-c39-2', [marked], invalid('subject.id', 'has_records', { remaining: ['con_3', 'eng_2'] })),
    ],
  },
  {
    name: 'a linked contact cannot be marked: is_linked',
    domain: 'crm',
    steps: [
      ...linkedEngagement('k-c40'),
      write('contact', 'con_2', 2, 'k-c40-1', [marked], invalid('subject.id', 'is_linked', { remaining: ['eng_3'] })),
    ],
  },
  {
    name: 'marking twice is already_marked',
    domain: 'crm',
    steps: [...orgAndEngagement('k-c41'), write('engagement', 'eng_2', 2, 'k-c41-1', [marked, marked], invalid('subject.id', 'already_marked'))],
  },
  {
    name: 'a marked record cannot be referenced: created_in_error',
    domain: 'crm',
    steps: [
      ...orgAndEngagement('k-c42'),
      create('contact', 'k-c42-1', [contact('org_1')], accepted),
      write('contact', 'con_3', 3, 'k-c42-2', [marked], { status: 'accepted', version: 4 }),
      write('engagement', 'eng_2', 2, 'k-c42-3', [linked('con_3', 'client')], invalid('events[0].data.contactId', 'created_in_error')),
      write('engagement', 'eng_2', 2, 'k-c42-4', [marked], { status: 'accepted', version: 5 }),
      write('organization', 'org_1', 1, 'k-c42-5', [marked], { status: 'accepted', version: 6 }),
      create('contact', 'k-c42-6', [contact('org_1')], invalid('events[0].data.organizationId', 'created_in_error')),
      write('contact', 'con_3', 4, 'k-c42-7', [voided(4)], invalid('events[0].voids', 'organization_in_error')),
    ],
  },
  {
    name: 'a void that relinks a marked contact is linked_contact_in_error',
    domain: 'crm',
    steps: [
      ...linkedEngagement('k-c43'),
      write('engagement', 'eng_3', 4, 'k-c43-1', [unlinked('con_2')], { status: 'accepted', version: 5 }),
      write('contact', 'con_2', 2, 'k-c43-2', [marked], { status: 'accepted', version: 6 }),
      write('engagement', 'eng_3', 5, 'k-c43-3', [voided(5)], invalid('events[0].voids', 'linked_contact_in_error')),
    ],
  },
  {
    name: 'batched violations get the same rule as single ones, at their own index (SC-003)',
    domain: 'crm',
    steps: [
      ...linkedEngagement('k-c45'),
      write('engagement', 'eng_3', 4, 'k-c45-1', [renamed, stage('closed')], invalid('events[1].data.stage', 'use_engagement_closed')),
      write('engagement', 'eng_3', 4, 'k-c45-2', [renamed, linked('con_2', 'client')], invalid('events[1].data.contactId', 'already_linked')),
      write('engagement', 'eng_3', 4, 'k-c45-3', [renamed, waitOn('con_404')], invalid('events[1].type', 'use_change_task')),
      write('engagement', 'eng_3', 4, 'k-c45-4', [renamed, channel('slack', 'northwind'), channel('email', 'team@example.com')], invalid('events[2].data.name', 'main_channel_exists')),
      write('engagement', 'eng_3', 4, 'k-c45-5', [waitingTask('con_2')], { status: 'accepted', version: 5 }),
      write('engagement', 'eng_3', 5, 'k-c45-6', [renamed, voided(4)], invalid('events[1].voids', 'waiting_on_not_linked')),
      write('engagement', 'eng_3', 5, 'k-c45-7', [stage('active'), closed('completed')], { status: 'accepted', version: 7 }),
      write('engagement', 'eng_3', 7, 'k-c45-8', [renamed, reopened('contacted')], invalid('subject.id', 'use_new_engagement')),
      create('engagement', 'k-c45-9', [engagement({ engagementType: 'retainer' }), renamed], invalid('events[0].data.engagementType', 'one_of: scoped, ongoing')),
      write('organization', 'org_1', 1, 'k-c45-10', [{ type: 'organization_changed', data: { name: 'Northwind Batched Co' } }, marked], invalid('subject.id', 'has_records', { remaining: ['con_2', 'eng_3'] })),
      create('contact', 'k-c45-11', [contact('org_1', 'Batched Example'), channel('Telegram', '+1 555 0191'), channel('Tele-gram', '+1 555 0192')], invalid('events[2].data.name', 'near_match', { nearMatches: ['telegram'] })),
      create('engagement', 'k-c45-12', [engagement({ source: 'Referral' }), { type: 'engagement_changed', data: { source: 'referal' } }], invalid('events[1].data.source', 'near_match', { nearMatches: ['referral'] })),
      read('engagement', 'eng_3', { status: 'ok', version: 7, state: { name: 'Store rebuild', stage: 'closed', openTasks: [{ taskId: 'tsk_5' }] } }),
    ],
  },
  {
    name: 'accents and emoji round-trip exactly; a vocabulary value keeps its accent',
    domain: 'crm',
    steps: [
      create('organization', 'k-c44-1', [organization('Panadería Ñandú Example 🥐')], accepted),
      create('contact', 'k-c44-2', [contact('org_1', 'José Pérez Example 👋'), channel('WhatsApp', 'José · +1 555 0150 ☎️')], accepted),
      create('engagement', 'k-c44-3', [engagement({ name: 'Tienda nueva ✨', source: 'Référido' })], accepted),
      read('contact', 'con_2', {
        status: 'ok',
        state: {
          name: 'José Pérez Example 👋',
          organization: { organizationId: 'org_1', name: 'Panadería Ñandú Example 🥐' },
          channels: [{ name: 'whatsapp', value: 'José · +1 555 0150 ☎️' }],
        },
      }),
      read('engagement', 'eng_4', { status: 'ok', state: { name: 'Tienda nueva ✨', source: 'référido' } }),
    ],
  },
];

const clientWork = { name: 'Checkout nuevo', engagementType: 'scoped', serviceLine: 'cro', source: 'upwork' };

const onAcme = (key: string, version: number, serviceLine: string, extra: Record<string, unknown> = {}) => ({
  idempotencyKey: key,
  organization: { id: 'org_1', version },
  contact: { id: 'con_3' },
  engagement: { ...clientWork, serviceLine },
  ...extra,
});

const newAcme = {
  idempotencyKey: 'k-ae-1',
  organization: { name: 'Acme Studio', website: 'https://acme.example' },
  contact: { name: 'Ana Prueba', channel: { name: 'email', value: 'ana@acme.example' } },
  engagement: clientWork,
  task: { title: 'Enviar el plan', dueDate: '2026-12-10' },
  logEntry: 'Ana pidió un plan.',
};

crmScenarios.push({
  name: 'add_engagement registers a client on both doors',
  domain: 'crm',
  steps: [
    {
      call: 'add_engagement',
      input: newAcme,
      expect: { status: 'accepted', organizationId: 'org_1', contactId: 'con_3', engagementId: 'eng_5', version: 8, openTasks: [{ taskId: 'tsk_8', title: 'Enviar el plan' }] },
      case: 'accepted',
    },
    { call: 'add_engagement', input: newAcme, expect: { status: 'accepted', engagementId: 'eng_5', version: 8, openTasks: [{ taskId: 'tsk_8' }] }, case: 'retry' },
    { call: 'add_engagement', input: { ...newAcme, logEntry: 'Otra cosa.' }, expect: { status: 'rejected', reason: 'key_conflict' } },
    { call: 'add_engagement', input: onAcme('k-ae-2', 1, 'seo'), expect: { status: 'rejected', reason: 'stale', version: 2, subject: { kind: 'organization', id: 'org_1' } }, case: 'stale' },
    { call: 'add_engagement', input: onAcme('k-ae-3', 2, ' CRO'), expect: invalid('engagement.serviceLine', 'open_engagement_exists', { remaining: ['eng_5'] }), case: 'invalid' },
    { call: 'add_engagement', input: onAcme('k-ae-4', 2, 'seo', { task: { title: 'a'.repeat(121) } }), expect: invalid('task.title', 'too_long: 120'), case: 'limit' },
    { call: 'add_engagement', input: onAcme('k-ae-5', 2, 'seo'), expect: { status: 'accepted', engagementId: 'eng_9', version: 10, openTasks: [] } },
    write('organization', 'org_1', 2, 'k-ae-dnc', [{ type: 'do_not_contact_set', data: {} }], { status: 'accepted', version: 11 }),
    { call: 'add_engagement', input: onAcme('k-ae-6', 2, 'ads'), expect: invalid('organization.id', 'do_not_contact') },
    read('engagement', 'eng_5', { status: 'ok', version: 8, state: { stage: 'conversation', serviceLine: 'cro' } }),
  ],
});

const website = (value: string) => ({ type: 'website_set', data: { website: value } });

crmScenarios.push({
  name: 'websites, do not contact, search and the retired lead events on both doors',
  domain: 'crm',
  steps: [
    create('organization', 'k-ws-org', [organization()], { status: 'accepted', version: 1 }),
    create('contact', 'k-ws-con', [contact('org_1'), channel('email', 'ana@northwind.example')], { status: 'accepted', version: 3 }),
    write('organization', 'org_1', 1, 'k-ws-1', [website('https://northwind.example')], { status: 'accepted', version: 4 }),
    create('organization', 'k-ws-acme', [organization('Acme Studio')], { status: 'accepted', version: 5 }),
    write('organization', 'org_5', 5, 'k-ws-2', [website('www.northwind.example')], invalid('events[0].data.website', 'domain_taken', { remaining: ['org_1'] })),
    write('organization', 'org_5', 5, 'k-ws-3', [website('northwind')], invalid('events[0].data.website', 'not_a_website')),
    { call: 'search', input: { text: 'northwind' }, expect: { status: 'ok', candidates: [{ organizationId: 'org_1', matchedBy: 'name', openEngagements: [] }], more: 0 } },
    { call: 'search', input: { text: 'ANA@northwind.example' }, expect: { status: 'ok', candidates: [{ organizationId: 'org_1', matchedBy: 'channel', contacts: [{ contactId: 'con_2', matchedChannel: 'email' }] }] } },
    { call: 'search', input: { text: ' ' }, expect: invalid('text', 'empty') },
    write('organization', 'org_1', 4, 'k-ws-dnc-1', [{ type: 'do_not_contact_set', data: {} }], { status: 'accepted', version: 6 }),
    write('organization', 'org_1', 6, 'k-ws-dnc-2', [{ type: 'do_not_contact_set', data: {} }], invalid('subject.id', 'no_change')),
    write('organization', 'org_1', 6, 'k-ws-void', [voided(6)], { status: 'accepted', version: 7 }),
    write('organization', 'org_1', 7, 'k-ws-lead', [{ type: 'lead_added', data: { serviceLine: 'cro', source: 'linkedin' } }], invalid('events[0].type', 'retired_type')),
    read('organization', 'org_1', { status: 'ok', version: 7, state: { doNotContact: false, website: 'https://northwind.example', leads: [] } }),
  ],
});
