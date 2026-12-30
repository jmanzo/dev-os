import type Database from 'better-sqlite3';
import { given, idOf, invalid, isRecord, unknownKey } from '../events/composed.ts';
import type { Composed, FieldMap, Input, PlannedStep } from '../events/composed.ts';
import type { Invalid } from '../events/domain.ts';
import type { Accepted, StoredEvent } from '../events/event-store.ts';
import type { NewEvent } from '../events/validate-write.ts';
import { contactState, liveEngagementsOf, organizationState, stateAt } from './lookups.ts';
import { openTasksOf } from './read.ts';
import type { OpenTask } from './read.ts';
import { normalize } from './vocabulary.ts';

export type AddEngagementAccepted = {
  status: 'accepted';
  organizationId: string;
  contactId: string;
  engagementId: string;
  version: number;
  events: StoredEvent[];
  openTasks: OpenTask[];
};

const defaultStage = 'conversation';

const inputKeys = ['idempotencyKey', 'organization', 'contact', 'engagement', 'task', 'logEntry'];
const engagementKeys = ['name', 'engagementType', 'serviceLine', 'source', 'confirmNewServiceLine', 'confirmNewSource', 'stage'];
const taskKeys = ['title', 'dueDate', 'deadline', 'estimate'];

type Existing = { existing: true; id: string };
type New = { existing: false; data: Input };
type OrganizationPart = (Existing & { version: number }) | New;
type ContactPart = Existing | New;

function part(input: Input, field: string): { record: Input } | Invalid {
  const value = input[field];
  if (value === undefined) return invalid(field, 'missing');
  return isRecord(value) ? { record: value } : invalid(field, 'not_object');
}

function checkOrganization(input: Input): OrganizationPart | Invalid {
  const found = part(input, 'organization');
  if ('status' in found) return found;
  const { record } = found;
  if (!('id' in record)) {
    const extra = unknownKey(record, ['name', 'website'], 'organization.');
    if (extra) return extra;
    if (typeof record.website === 'string' && record.website.trim() === '') return invalid('organization.website', 'empty');
    return { existing: false, data: record };
  }
  const problem = unknownKey(record, ['id', 'version'], 'organization.');
  if (problem) return problem;
  const { id, version } = record;
  if (typeof id !== 'string') return invalid('organization.id', 'wrong_kind');
  if (version === undefined) return invalid('organization.version', 'missing');
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0) return invalid('organization.version', 'wrong_kind');
  return { existing: true, id, version };
}

function checkContact(input: Input): ContactPart | Invalid {
  const found = part(input, 'contact');
  if ('status' in found) return found;
  const { record } = found;
  if ('id' in record) {
    const problem = unknownKey(record, ['id'], 'contact.');
    if (problem) return problem;
    return typeof record.id === 'string' ? { existing: true, id: record.id } : invalid('contact.id', 'wrong_kind');
  }
  const problem = unknownKey(record, ['name', 'channel'], 'contact.');
  if (problem) return problem;
  if (record.channel !== undefined) {
    if (!isRecord(record.channel)) return invalid('contact.channel', 'not_object');
    const inner = unknownKey(record.channel, ['name', 'value', 'confirmNew'], 'contact.channel.');
    if (inner) return inner;
  }
  return { existing: false, data: record };
}

function checkEngagement(input: Input): { record: Input } | Invalid {
  const found = part(input, 'engagement');
  if ('status' in found) return found;
  const problem = unknownKey(found.record, engagementKeys, 'engagement.');
  if (problem) return problem;
  const missing = ['serviceLine', 'source'].find((field) => found.record[field] === undefined);
  return missing === undefined ? found : invalid(`engagement.${missing}`, 'missing');
}

function checkTask(input: Input): Invalid | undefined {
  if (input.task === undefined) return undefined;
  return isRecord(input.task) ? unknownKey(input.task, taskKeys, 'task.') : invalid('task', 'not_object');
}

function checkStored(db: Database.Database, organization: OrganizationPart, contact: ContactPart, serviceLine: unknown): Invalid | undefined {
  const found = organization.existing ? organizationState(db, organization.id) : undefined;
  if (organization.existing) {
    if (!found) return invalid('organization.id', 'not_found');
    if (found.createdInError) return invalid('organization.id', 'created_in_error');
  }
  if (contact.existing) {
    const person = contactState(db, contact.id);
    if (!person) return invalid('contact.id', 'not_found');
    if (person.createdInError) return invalid('contact.id', 'created_in_error');
    if (person.organizationId !== found?.id) return invalid('contact.id', 'other_organization');
  }
  if (!found) return undefined;
  if (found.doNotContact) return invalid('organization.id', 'do_not_contact');
  if (typeof serviceLine !== 'string') return undefined;
  const line = normalize(serviceLine);
  const remaining = liveEngagementsOf(db, found.id)
    .filter((engagement) => engagement.stage !== 'closed' && engagement.serviceLine === line)
    .map((engagement) => engagement.id)
    .sort();
  return remaining.length > 0 ? { ...invalid('engagement.serviceLine', 'open_engagement_exists'), remaining } : undefined;
}

const organizationFields: FieldMap = (_index, inner) => (inner === undefined ? 'organization' : `organization.${inner}`);

const contactFields: FieldMap = (index, inner) => {
  if (index === 1) return inner === undefined ? 'contact.channel' : `contact.channel.${inner}`;
  if (inner === 'organizationId') return 'organization.id';
  return inner === undefined ? 'contact' : `contact.${inner}`;
};

function engagementFields(types: readonly string[]): FieldMap {
  return (index, inner, field) => {
    if (index === undefined) return field;
    switch (types[index]) {
      case 'contact_linked':
        return 'contact.id';
      case 'log_entry_added':
        return 'logEntry';
      case 'task_added':
        return inner === undefined ? 'task' : `task.${inner}`;
      default:
        if (inner === 'organizationId') return 'organization.id';
        return inner === undefined ? 'engagement' : `engagement.${inner}`;
    }
  };
}

export type AddEngagementPlan = Extract<Composed, { ok: true }> & { organizationId(steps: readonly Accepted[]): string; contactId(steps: readonly Accepted[]): string };

export function buildAddEngagement(db: Database.Database, input: unknown): AddEngagementPlan | Extract<Composed, { ok: false }> {
  const fail = (rejection: Invalid) => ({ ok: false as const, rejection });
  if (!isRecord(input)) return fail(invalid('input', 'not_object'));
  const problem = unknownKey(input, inputKeys);
  if (problem) return fail(problem);
  const key = input.idempotencyKey;
  if (key === undefined) return fail(invalid('idempotencyKey', 'missing'));
  if (typeof key !== 'string' || key === '') return fail(invalid('idempotencyKey', 'wrong_kind'));
  const organization = checkOrganization(input);
  if ('status' in organization) return fail(organization);
  const contact = checkContact(input);
  if ('status' in contact) return fail(contact);
  const engagement = checkEngagement(input);
  if ('status' in engagement) return fail(engagement);
  const taskProblem = checkTask(input);
  if (taskProblem) return fail(taskProblem);

  const steps: PlannedStep[] = [];
  const organizationId = (earlier: readonly Accepted[]): string => (organization.existing ? organization.id : (idOf(earlier, 0) ?? ''));
  if (!organization.existing) {
    const { data } = organization;
    const events: NewEvent[] = [{ type: 'organization_created', data: given(data, ['name']) }];
    if (data.website !== undefined) events.push({ type: 'website_set', data: given(data, ['website']) });
    steps.push({ build: () => ({ subject: { kind: 'organization' }, version: 0, events }), fields: organizationFields });
  }
  const contactIndex = steps.length;
  const contactId = (earlier: readonly Accepted[]): string => (contact.existing ? contact.id : (idOf(earlier, contactIndex) ?? ''));
  if (!contact.existing) {
    const { data } = contact;
    const channel: NewEvent[] = isRecord(data.channel) ? [{ type: 'channel_added', data: data.channel }] : [];
    steps.push({
      build: (earlier) => ({
        subject: { kind: 'contact' },
        version: 0,
        events: [{ type: 'contact_created', data: { organizationId: organizationId(earlier), ...given(data, ['name']) } }, ...channel],
      }),
      fields: contactFields,
    });
  }
  const { record } = engagement;
  const extras: NewEvent[] = [
    ...(input.logEntry === undefined ? [] : [{ type: 'log_entry_added', data: { text: input.logEntry } }]),
    ...(isRecord(input.task) ? [{ type: 'task_added', data: given(input.task, taskKeys) }] : []),
  ];
  steps.push({
    build: (earlier) => ({
      subject: { kind: 'engagement' },
      version: 0,
      events: [
        { type: 'engagement_created', data: { organizationId: organizationId(earlier), stage: defaultStage, ...given(record, engagementKeys) } },
        { type: 'contact_linked', data: { contactId: contactId(earlier), engagementRole: 'client' } },
        ...extras,
      ],
    }),
    fields: engagementFields(['engagement_created', 'contact_linked', ...extras.map((event) => event.type)]),
  });
  return {
    ok: true,
    key,
    steps,
    before: {
      check: () => checkStored(db, organization, contact, record.serviceLine),
      ...(organization.existing ? { cited: { subject: { kind: 'organization', id: organization.id }, version: organization.version } } : {}),
    },
    organizationId,
    contactId,
  };
}

export function addEngagementResult(db: Database.Database, plan: AddEngagementPlan, steps: readonly Accepted[]): AddEngagementAccepted {
  const last = steps.length - 1;
  const engagementId = idOf(steps, last) ?? '';
  const version = steps[last]?.version ?? 0;
  const written = stateAt(db, 'engagement', engagementId, version);
  return {
    status: 'accepted',
    organizationId: plan.organizationId(steps),
    contactId: plan.contactId(steps),
    engagementId,
    version,
    events: steps.flatMap((step) => step.events),
    openTasks: written?.kind === 'engagement' ? openTasksOf(db, written.state) : [],
  };
}
