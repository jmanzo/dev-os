import { describe, expect } from 'vitest';
import type { Subject } from '../../../src/core/events/index.ts';
import { appendNow, create, createContact, createEngagement, createOrganization, idOf, readState, test, versionNow } from '../../support/crm-store.ts';
import type { CrmStore } from '../../support/crm-store.ts';
import { standupOf } from '../../support/daily-setup.ts';
import { callIntent } from '../../support/intents.ts';

type Input = Record<string, unknown>;
type Registered = { status: 'accepted'; organizationId: string; contactId: string; engagementId: string; version: number; events: { type: string; sequence: number; subject: Subject; data: Input }[]; openTasks: Input[] };

const work = { name: 'Checkout nuevo', engagementType: 'scoped', serviceLine: 'cro', source: 'upwork' };

const newClient = {
  idempotencyKey: 'client-acme',
  organization: { name: 'Acme Studio', website: 'https://www.acme.example/' },
  contact: { name: 'Ana Prueba', channel: { name: 'email', value: 'ana@acme.example' } },
  engagement: work,
};

function register(crmStore: CrmStore, input: Input): Registered {
  const result = callIntent(crmStore, 'add_engagement', input);
  if (result.status !== 'accepted') throw new Error(`expected accepted, got ${JSON.stringify(result)}`);
  return result as unknown as Registered;
}

const organizationSubject = (id: string): Subject => ({ kind: 'organization', id });

function existingClient(crmStore: CrmStore) {
  const { store } = crmStore;
  const organizationId = idOf(createOrganization(store, 'Acme Studio', 'k-org'));
  const contactId = idOf(createContact(store, organizationId, 'Ana Prueba', 'k-con'));
  const subject = organizationSubject(organizationId);
  const input = (key: string, engagement: Input = {}, extra: Input = {}): Input => ({
    idempotencyKey: key,
    organization: { id: organizationId, version: versionNow(store, subject) },
    contact: { id: contactId },
    engagement: { ...work, ...engagement },
    ...extra,
  });
  return { organizationId, contactId, subject, input };
}

const doNotContact = [{ type: 'do_not_contact_set', data: {} }];
const createdInError = [{ type: 'created_in_error', data: { reason: 'duplicado' } }];
const invalid = (field: string, rule: string, extra: Input = {}) => ({ status: 'rejected', reason: 'invalid', field, rule, ...extra });

describe('add_engagement registers a client in one call (US1)', () => {
  test('a new organization with its website, a new contact with its channel and the engagement', ({ dailyStore }) => {
    const result = register(dailyStore, newClient);
    const { organizationId, contactId, engagementId } = result;
    expect(result.events.map((event) => [event.subject.id, event.type])).toEqual([
      [organizationId, 'organization_created'],
      [organizationId, 'website_set'],
      [contactId, 'contact_created'],
      [contactId, 'channel_added'],
      [engagementId, 'engagement_created'],
      [engagementId, 'contact_linked'],
    ]);
    expect(Object.keys(result).sort()).toEqual(['contactId', 'engagementId', 'events', 'openTasks', 'organizationId', 'status', 'version']);
    expect(result.version).toBe(versionNow(dailyStore.store, { kind: 'engagement', id: engagementId }));
    expect(result.openTasks).toEqual([]);
    expect(readState(dailyStore.db, organizationSubject(organizationId)).state).toMatchObject({ name: 'Acme Studio', website: 'https://www.acme.example/' });
    expect(callIntent(dailyStore, 'engagement_brief', { engagementId })).toMatchObject({
      status: 'ok',
      name: 'Checkout nuevo',
      stage: 'conversation',
      engagementType: 'scoped',
      serviceLine: 'cro',
      organization: { organizationId, name: 'Acme Studio' },
      contacts: [{ contactId, name: 'Ana Prueba', engagementRole: 'client', channels: [{ name: 'email', value: 'ana@acme.example' }] }],
    });
    expect(standupOf(dailyStore).engagements).toMatchObject([{ engagementId, stage: 'conversation', version: result.version }]);
  });

  test('an existing organization and contact: only the engagement is created', ({ dailyStore }) => {
    const { organizationId, contactId, subject, input } = existingClient(dailyStore);
    const versions = () => [versionNow(dailyStore.store, subject), versionNow(dailyStore.store, { kind: 'contact', id: contactId })];
    const before = versions();
    const result = register(dailyStore, input('client-again'));
    expect(result).toMatchObject({ organizationId, contactId });
    expect(result.events.map((event) => event.type)).toEqual(['engagement_created', 'contact_linked']);
    expect(versions()).toEqual(before);
    expect(readState(dailyStore.db, { kind: 'contact', id: contactId }).state).toMatchObject({ engagements: [{ engagementId: result.engagementId }] });
  });

  test('a signed client: stage active with a first task and a first log entry raises no alert for either', ({ dailyStore }) => {
    const { input } = existingClient(dailyStore);
    const task = { title: 'Enviar el plan', dueDate: '2026-11-25', deadline: true, estimate: 30 };
    const result = register(dailyStore, input('client-signed', { stage: 'active' }, { task, logEntry: 'Firmó el contrato.' }));
    expect(result.events.map((event) => event.type)).toEqual(['engagement_created', 'contact_linked', 'log_entry_added', 'task_added']);
    expect(result.openTasks).toMatchObject([{ title: 'Enviar el plan', dueDate: '2026-11-25', deadline: true, estimate: 30 }]);
    expect(callIntent(dailyStore, 'engagement_brief', { engagementId: result.engagementId })).toMatchObject({
      stage: 'active',
      openTasks: [{ title: 'Enviar el plan' }],
      logEntries: [{ text: 'Firmó el contrato.' }],
    });
    const kinds = ((standupOf(dailyStore).alerts ?? []) as { kind: string }[]).map((alert) => alert.kind);
    expect(kinds).not.toContain('no_open_task');
    expect(kinds).not.toContain('no_log_entry');
  });

  test('a retry returns the first result, open tasks included, after the task is closed', ({ crmStore }) => {
    const { input } = existingClient(crmStore);
    const call = input('client-retry', {}, { task: { title: 'Llamar a Ana' } });
    const first = register(crmStore, call);
    const taskId = first.openTasks[0]?.taskId;
    expect(callIntent(crmStore, 'close_task', { engagementId: first.engagementId, version: first.version, idempotencyKey: 'k-close', taskId, summary: 'Hecho.' })).toMatchObject({ status: 'accepted' });
    const before = crmStore.snapshot();
    expect(callIntent(crmStore, 'add_engagement', call)).toEqual(first);
    expect(crmStore.snapshot()).toEqual(before);
  });
});

type Existing = ReturnType<typeof existingClient>;
type Rejected = { name: string; field: string; rule: string; prepare?: (crmStore: CrmStore, client: Existing) => Input; call: (client: Existing, prepared: Input) => Input };

const over = (field: 'organization' | 'contact' | 'engagement', value: unknown) => () => ({ ...newClient, [field]: value });
const openIn = (serviceLine: string, extra: Input = {}) => (crmStore: CrmStore, client: Existing): Input => ({
  remaining: [idOf(createEngagement(crmStore.store, { organizationId: client.organizationId, name: 'Abierto', serviceLine, ...extra }, 'k-open'))],
});
const inUse = (crmStore: CrmStore, client: Existing): Input => {
  createEngagement(crmStore.store, { organizationId: client.organizationId, name: 'Otro', serviceLine: 'development', source: 'referral' }, 'k-used');
  appendNow(crmStore.store, { kind: 'contact', id: client.contactId }, 'k-chn', [{ type: 'channel_added', data: { name: 'telegram', value: '@ana' } }]);
  return {};
};
const strangerOf = (crmStore: CrmStore): string => idOf(createContact(crmStore.store, idOf(createOrganization(crmStore.store, 'Northwind Example Co', 'k-org-2')), 'Ben Example', 'k-con-2'));

const rejected: Rejected[] = [
  { name: 'an unknown organization', field: 'organization.id', rule: 'not_found', call: ({ input }) => ({ ...input('k-r'), organization: { id: 'org_404', version: 1 } }) },
  { name: 'an unknown contact', field: 'contact.id', rule: 'not_found', call: ({ input }) => ({ ...input('k-r'), contact: { id: 'con_404' } }) },
  {
    name: 'an organization marked as created in error',
    field: 'organization.id',
    rule: 'created_in_error',
    prepare: (crmStore) => {
      const id = idOf(createOrganization(crmStore.store, 'Duplicada', 'k-dup'));
      appendNow(crmStore.store, organizationSubject(id), 'k-mark', createdInError);
      return { id };
    },
    call: ({ input }, { id }) => ({ ...input('k-r'), organization: { id, version: 1 } }),
  },
  {
    name: 'a contact marked as created in error',
    field: 'contact.id',
    rule: 'created_in_error',
    prepare: (crmStore, { contactId }) => {
      appendNow(crmStore.store, { kind: 'contact', id: contactId }, 'k-mark', createdInError);
      return {};
    },
    call: ({ input }) => input('k-r'),
  },
  { name: 'a contact of another organization', field: 'contact.id', rule: 'other_organization', prepare: (crmStore) => ({ id: strangerOf(crmStore) }), call: ({ input }, { id }) => ({ ...input('k-r'), contact: { id } }) },
  { name: 'an existing contact with a new organization', field: 'contact.id', rule: 'other_organization', call: ({ contactId }) => ({ ...newClient, contact: { id: contactId } }) },
  {
    name: 'an organization marked do not contact',
    field: 'organization.id',
    rule: 'do_not_contact',
    prepare: (crmStore, { subject }) => {
      appendNow(crmStore.store, subject, 'k-dnc', doNotContact);
      return {};
    },
    call: ({ input }) => input('k-r'),
  },
  {
    name: 'a do-not-contact mark set after the read, which is not reported as stale',
    field: 'organization.id',
    rule: 'do_not_contact',
    prepare: (crmStore, { subject, input }) => {
      const read = input('k-r');
      appendNow(crmStore.store, subject, 'k-dnc', doNotContact);
      return { read };
    },
    call: (_client, { read }) => read as Input,
  },
  { name: 'an open engagement in the service line', field: 'engagement.serviceLine', rule: 'open_engagement_exists', prepare: openIn('cro'), call: ({ input }) => input('k-r') },
  { name: 'an open engagement in the service line, written another way', field: 'engagement.serviceLine', rule: 'open_engagement_exists', prepare: openIn('cro'), call: ({ input }) => input('k-r', { serviceLine: ' CRO' }) },
  {
    name: 'an open engagement in a service line confirmed as new',
    field: 'engagement.serviceLine',
    rule: 'open_engagement_exists',
    prepare: openIn('cro'),
    call: ({ input }) => input('k-r', { confirmNewServiceLine: true }),
  },
  {
    name: 'the website of another organization',
    field: 'organization.website',
    rule: 'domain_taken',
    prepare: (crmStore, { organizationId, subject }) => {
      appendNow(crmStore.store, subject, 'k-web', [{ type: 'website_set', data: { website: 'acme.example' } }]);
      return { remaining: [organizationId] };
    },
    call: over('organization', { name: 'Acme Copia', website: 'WWW.ACME.example' }),
  },
  { name: 'a service line close to one in use', field: 'engagement.serviceLine', rule: 'near_match', prepare: (...args) => ({ ...inUse(...args), nearMatches: ['development'] }), call: ({ input }) => input('k-r', { serviceLine: 'Developmnet' }) },
  { name: 'a source close to one in use', field: 'engagement.source', rule: 'near_match', prepare: (...args) => ({ ...inUse(...args), nearMatches: ['referral'] }), call: ({ input }) => input('k-r', { source: 'referal' }) },
  {
    name: 'a channel name close to one in use',
    field: 'contact.channel.name',
    rule: 'near_match',
    prepare: (...args) => ({ ...inUse(...args), nearMatches: ['telegram'] }),
    call: over('contact', { name: 'Ben Prueba', channel: { name: 'tele-gram', value: '@ben' } }),
  },
  { name: 'the stage closed, with a new organization and contact', field: 'engagement.stage', rule: 'one_of: identified, contacted, conversation, proposal, active, waiting, paused', call: over('engagement', { ...work, stage: 'closed' }) },
  { name: 'an unknown engagement type', field: 'engagement.engagementType', rule: 'one_of: scoped, ongoing', call: over('engagement', { ...work, engagementType: 'retainer' }) },
  { name: 'no organization', field: 'organization', rule: 'missing', call: over('organization', undefined) },
  { name: 'no organization version', field: 'organization.version', rule: 'missing', call: ({ input, organizationId }) => ({ ...input('k-r'), organization: { id: organizationId } }) },
  { name: 'a version that is not a number', field: 'organization.version', rule: 'wrong_kind', call: ({ input, organizationId }) => ({ ...input('k-r'), organization: { id: organizationId, version: '1' } }) },
  { name: 'an ID that is not text', field: 'organization.id', rule: 'wrong_kind', call: ({ input }) => ({ ...input('k-r'), organization: { id: 7, version: 1 } }) },
  { name: 'a contact ID that is not text', field: 'contact.id', rule: 'wrong_kind', call: ({ input }) => ({ ...input('k-r'), contact: { id: null } }) },
  { name: 'an ID and a name for the organization', field: 'organization.name', rule: 'not_defined', call: ({ input, organizationId }) => ({ ...input('k-r'), organization: { id: organizationId, version: 1, name: 'Acme' } }) },
  { name: 'an empty organization name', field: 'organization.name', rule: 'empty', call: over('organization', { name: ' ' }) },
  { name: 'an empty website', field: 'organization.website', rule: 'empty', call: over('organization', { name: 'Acme', website: '' }) },
  { name: 'a website of only spaces', field: 'organization.website', rule: 'empty', call: over('organization', { name: 'Acme', website: '  ' }) },
  { name: 'no contact', field: 'contact', rule: 'missing', call: over('contact', undefined) },
  { name: 'no contact name', field: 'contact.name', rule: 'missing', call: over('contact', { channel: { name: 'email', value: 'x@acme.example' } }) },
  { name: 'an empty channel value', field: 'contact.channel.value', rule: 'empty', call: over('contact', { name: 'Ana', channel: { name: 'email', value: ' ' } }) },
  { name: 'an unlisted channel field', field: 'contact.channel.accessHint', rule: 'not_defined', call: over('contact', { name: 'Ana', channel: { name: 'email', value: 'x', accessHint: 'y' } }) },
  { name: 'no engagement', field: 'engagement', rule: 'missing', call: over('engagement', undefined) },
  { name: 'no engagement name', field: 'engagement.name', rule: 'missing', call: over('engagement', { ...work, name: undefined }) },
  { name: 'no service line', field: 'engagement.serviceLine', rule: 'missing', call: over('engagement', { ...work, serviceLine: undefined }) },
  { name: 'an empty service line', field: 'engagement.serviceLine', rule: 'empty', call: over('engagement', { ...work, serviceLine: ' ' }) },
  { name: 'no source', field: 'engagement.source', rule: 'missing', call: over('engagement', { ...work, source: undefined }) },
  { name: 'an unlisted engagement field', field: 'engagement.folder', rule: 'not_defined', call: over('engagement', { ...work, folder: '/tmp' }) },
  { name: 'an empty task title', field: 'task.title', rule: 'empty', call: () => ({ ...newClient, task: { title: ' ' } }) },
  { name: 'a task title over its limit', field: 'task.title', rule: 'too_long: 120', call: () => ({ ...newClient, task: { title: 'a'.repeat(121) } }) },
  { name: 'a waiting on, which the task does not take', field: 'task.waitingOn', rule: 'not_defined', call: () => ({ ...newClient, task: { title: 'T', waitingOn: 'con_1' } }) },
  { name: 'a task that is not an object', field: 'task', rule: 'not_object', call: () => ({ ...newClient, task: 'T' }) },
  { name: 'a log entry over its limit', field: 'logEntry', rule: 'too_long: 600', call: () => ({ ...newClient, logEntry: 'a'.repeat(601) }) },
  { name: 'an unlisted field', field: 'colour', rule: 'not_defined', call: () => ({ ...newClient, colour: 'red' }) },
  { name: 'no key', field: 'idempotencyKey', rule: 'missing', call: () => ({ ...newClient, idempotencyKey: undefined }) },
  { name: 'an empty key', field: 'idempotencyKey', rule: 'wrong_kind', call: () => ({ ...newClient, idempotencyKey: '' }) },
  { name: 'a key over 120 characters', field: 'idempotencyKey', rule: 'wrong_kind', call: () => ({ ...newClient, idempotencyKey: 'k'.repeat(121) }) },
];

const extrasOf = (prepared: Input): Input => Object.fromEntries(['remaining', 'nearMatches'].filter((key) => key in prepared).map((key) => [key, prepared[key]]));

describe('a rejected registration leaves nothing behind (US2)', () => {
  test.for(rejected.map((entry) => [entry.name, entry] as const))('%s', ([, entry], { crmStore }) => {
    const client = existingClient(crmStore);
    const prepared = entry.prepare?.(crmStore, client) ?? {};
    const call = entry.call(client, prepared);
    const before = crmStore.snapshot();
    const logged = crmStore.logLines().length;
    expect(callIntent(crmStore, 'add_engagement', call)).toEqual(invalid(entry.field, entry.rule, extrasOf(prepared)));
    expect(crmStore.snapshot()).toEqual(before);
    expect(crmStore.logLines()).toHaveLength(logged + 1);
  });

  test('an old organization version is stale, with the events since', ({ crmStore }) => {
    const { subject, input } = existingClient(crmStore);
    const call = input('k-stale');
    const renamed = appendNow(crmStore.store, subject, 'k-rename', [{ type: 'organization_changed', data: { name: 'Acme SAS' } }]);
    if (renamed.status !== 'accepted') throw new Error(JSON.stringify(renamed));
    const before = crmStore.snapshot();
    expect(callIntent(crmStore, 'add_engagement', call)).toEqual({ status: 'rejected', reason: 'stale', version: renamed.version, events: renamed.events, more: false, subject });
    expect(crmStore.snapshot()).toEqual(before);
  });

  test('the same key with other content is key_conflict', ({ crmStore }) => {
    const { input } = existingClient(crmStore);
    register(crmStore, input('k-same'));
    const before = crmStore.snapshot();
    expect(callIntent(crmStore, 'add_engagement', input('k-same', { name: 'Otra cosa' }))).toEqual({ status: 'rejected', reason: 'key_conflict' });
    expect(crmStore.snapshot()).toEqual(before);
  });
});

describe('what add_engagement must accept (US2)', () => {
  test('after the do-not-contact mark is voided', ({ crmStore }) => {
    const { subject, input } = existingClient(crmStore);
    const marked = appendNow(crmStore.store, subject, 'k-dnc', doNotContact);
    expect(callIntent(crmStore, 'add_engagement', input('k-a'))).toEqual(invalid('organization.id', 'do_not_contact'));
    appendNow(crmStore.store, subject, 'k-void', [{ type: 'event_voided', data: { reason: 'error' }, voids: marked.status === 'accepted' ? marked.version : 0 }]);
    expect(register(crmStore, input('k-a')).status).toBe('accepted');
  });

  test('after the open engagement of that service line is closed', ({ crmStore }) => {
    const { input } = existingClient(crmStore);
    const first = register(crmStore, input('k-first'));
    expect(callIntent(crmStore, 'add_engagement', input('k-second'))).toEqual(invalid('engagement.serviceLine', 'open_engagement_exists', { remaining: [first.engagementId] }));
    appendNow(crmStore.store, { kind: 'engagement', id: first.engagementId }, 'k-close', [{ type: 'engagement_closed', data: { closeReason: 'lost' } }]);
    expect(register(crmStore, input('k-second')).engagementId).not.toBe(first.engagementId);
  });

  test('a near match with its confirm flag, for the service line, the source and the channel name', ({ crmStore }) => {
    const client = existingClient(crmStore);
    inUse(crmStore, client);
    const result = register(crmStore, {
      ...newClient,
      contact: { name: 'Ben Prueba', channel: { name: 'tele-gram', value: '@ben', confirmNew: true } },
      engagement: { ...work, serviceLine: 'developmnet', confirmNewServiceLine: true, source: 'referal', confirmNewSource: true },
    });
    expect(result.events.find((event) => event.type === 'engagement_created')?.data).toMatchObject({ serviceLine: 'developmnet', source: 'referal' });
    expect(result.events.find((event) => event.type === 'channel_added')?.data).toMatchObject({ name: 'tele-gram' });
  });

  test('a retry, which stores nothing new although its engagement is now open in that service line', ({ crmStore }) => {
    const first = register(crmStore, newClient);
    const before = crmStore.snapshot();
    expect(callIntent(crmStore, 'add_engagement', newClient)).toEqual(first);
    expect(crmStore.snapshot()).toEqual(before);
    expect(callIntent(crmStore, 'add_engagement', { ...newClient, idempotencyKey: 'another-key' })).toMatchObject({ field: 'organization.website', rule: 'domain_taken' });
  });

  test('an engagement in another service line, or created in error, does not block it', ({ crmStore }) => {
    const { organizationId, input } = existingClient(crmStore);
    createEngagement(crmStore.store, { organizationId, name: 'SEO', serviceLine: 'seo' }, 'k-seo');
    const wrong = idOf(create(crmStore.store, 'engagement', 'k-wrong', [{ type: 'engagement_created', data: { organizationId, name: 'Error', engagementType: 'scoped', serviceLine: 'cro' } }]));
    appendNow(crmStore.store, { kind: 'engagement', id: wrong }, 'k-mark', createdInError);
    expect(register(crmStore, input('k-ok')).status).toBe('accepted');
  });
});
