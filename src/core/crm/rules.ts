import type Database from 'better-sqlite3';
import { invalidResult } from '../events/domain.ts';
import type { Invalid, Rejection } from '../events/domain.ts';
import type { StoredEvent } from '../events/event-store.ts';
import type { NewEvent, Write } from '../events/validate-write.ts';
import { channelAddedProblem } from './channel-rules.ts';
import type { ChannelOwner } from './channel-rules.ts';
import { crmEnums, openStages } from './enums.ts';
import { creationTypes, isChannelEvent, isRecordKind, notVoidableTypes } from './event-types.ts';
import type { RecordKind } from './event-types.ts';
import { checkInvariants } from './invariants.ts';
import { currentEngagementsOf, eventsOf, liveContactsOf, liveEngagementsOf, noteEngagementOf, row, stateOf, vocabularyValues } from './lookups.ts';
import type { Vocabulary } from './lookups.ts';
import { rowFromCreation } from './project.ts';
import { initialSubject, stepSubject } from './state.ts';
import { nearMatches, normalize } from './vocabulary.ts';
import { checkText, clearableFields, normalizeText, textLimits } from '../work/limits.ts';
import { isWorkEvent } from '../work/event-types.ts';
import { checkWork } from '../work/rules.ts';
import { checkFolder } from '../work/paths.ts';
import { dateIn, todayIn } from '../daily/calendar.ts';
import { isRetiredType } from '../lead/event-types.ts';
import { checkDomainRestored, checkOrganizationEvent } from './organization-rules.ts';
import type { Channel, ContactState, EngagementState, OrganizationState, SubjectState } from './state.ts';

export const crmRules = [
  'not_found',
  'created_in_error',
  'empty',
  'empty_change',
  'no_change',
  'one_of',
  'near_match',
  'other_organization',
  'use_engagement_closed',
  'use_engagement_reopened',
  'already_closed',
  'not_closed',
  'use_new_engagement',
  'already_linked',
  'not_linked',
  'is_waiting_on',
  'duplicate_channel',
  'main_channel_exists',
  'channel_not_found',
  'already_marked',
  'has_records',
  'is_linked',
  'creation_not_voidable',
  'waiting_on_not_linked',
  'duplicate_link',
  'linked_contact_in_error',
  'organization_in_error',
  'too_long',
  'task_not_found',
  'not_open',
  'summary_required',
  'reason_required',
  'use_change_task',
  'note_not_found',
  'already_retired',
  'document_not_found',
  'not_absolute',
  'not_normalized',
  'no_folder',
  'absolute_path',
  'parent_segment',
  'in_future',
  'gross_below_net',
  'after_became_active',
  'other_source',
  'domain_taken',
  'not_a_website',
  'retired_type',
] as const;

export type CrmRule = (typeof crmRules)[number];

export function invalid(field: string, rule: CrmRule | `one_of: ${string}` | `too_long: ${number}`, extra: Partial<Invalid> = {}): Invalid {
  return invalidResult(field, rule, extra);
}

export type Context = {
  db: Database.Database;
  write: Write & { subject: { id: string } };
  index: number;
  written: readonly StoredEvent[];
  voided: readonly number[];
  now: Date;
  timeZone: string;
};

type Data = Record<string, unknown>;

export function fieldPath(context: Context, field?: string): string {
  const base = `events[${String(context.index)}]`;
  return field === undefined ? `${base}.data` : `${base}.data.${field}`;
}

function oneOf(values: readonly string[]): `one_of: ${string}` {
  return `one_of: ${values.join(', ')}`;
}

function isEmpty(value: unknown): boolean {
  return typeof value === 'string' && value.trim() === '';
}

function checkName(data: Data, context: Context): Invalid | undefined {
  return isEmpty(data.name) ? invalid(fieldPath(context, 'name'), 'empty') : undefined;
}

function checkEnum(data: Data, field: string, values: readonly string[], context: Context): Invalid | undefined {
  const value = data[field];
  if (value === undefined) return undefined;
  return values.includes(value as string) ? undefined : invalid(fieldPath(context, field), oneOf(values));
}

export function checkReference(
  db: Database.Database,
  kind: RecordKind,
  id: unknown,
  field: string,
): Invalid | undefined {
  if (typeof id !== 'string') return undefined;
  const found = stateOf(db, kind, id);
  if (!found) return invalid(field, 'not_found');
  if (found.state.createdInError) return invalid(field, 'created_in_error');
  return undefined;
}

function checkFolderField(data: Data, context: Context): Invalid | undefined {
  if (typeof data.folder !== 'string') return undefined;
  const problem = checkFolder(data.folder);
  return problem === undefined ? undefined : invalid(fieldPath(context, 'folder'), problem);
}

function checkCreation(event: NewEvent, context: Context): Invalid | undefined {
  const { data } = event;
  const { db } = context;
  switch (event.type) {
    case 'organization_created':
      return checkName(data, context);
    case 'contact_created':
      return checkName(data, context) ?? checkReference(db, 'organization', data.organizationId, fieldPath(context, 'organizationId'));
    case 'engagement_created': {
      const problem =
        checkName(data, context) ??
        checkEnum(data, 'engagementType', crmEnums.engagement_type, context) ??
        checkEnum(data, 'stage', openStages, context) ??
        checkReference(db, 'organization', data.organizationId, fieldPath(context, 'organizationId')) ??
        checkReference(db, 'engagement', data.earlierEngagementId, fieldPath(context, 'earlierEngagementId')) ??
        checkFolderField(data, context);
      if (problem) return problem;
      if (typeof data.earlierEngagementId === 'string') {
        const earlier = row(db, 'engagement', data.earlierEngagementId);
        if (earlier && earlier.organization_id !== data.organizationId) {
          return invalid(fieldPath(context, 'earlierEngagementId'), 'other_organization');
        }
      }
      return undefined;
    }
    default:
      return undefined;
  }
}

function checkOrganization(state: OrganizationState, event: NewEvent, context: Context): Invalid | undefined {
  switch (event.type) {
    case 'organization_changed':
      return checkName(event.data, context);
    default:
      return checkOrganizationEvent(state, event, context);
  }
}

function checkChannel(channels: readonly Channel[], owner: ChannelOwner, event: NewEvent, context: Context): Invalid | undefined {
  const { data } = event;
  switch (event.type) {
    case 'channel_added': {
      if (isEmpty(data.name)) return invalid(fieldPath(context, 'name'), 'empty');
      if (isEmpty(data.value)) return invalid(fieldPath(context, 'value'), 'empty');
      const problem = channelAddedProblem(owner, channels, { name: data.name as string, value: data.value as string });
      return problem ? invalid(fieldPath(context, problem.field), problem.rule) : undefined;
    }
    case 'channel_changed': {
      const current = channels.find((channel) => channel.channelId === data.channelId);
      if (!current) return invalid(fieldPath(context, 'channelId'), 'channel_not_found');
      if (isEmpty(data.value)) return invalid(fieldPath(context, 'value'), 'empty');
      if (current.value === data.value) return invalid(fieldPath(context, 'value'), 'no_change');
      const duplicate = channels.some((channel) => channel.channelId !== current.channelId && channel.name === current.name && channel.value === data.value);
      return duplicate ? invalid(fieldPath(context, 'value'), 'duplicate_channel') : undefined;
    }
    case 'channel_retired':
    case 'channel_checked':
      return channels.some((channel) => channel.channelId === data.channelId) ? undefined : invalid(fieldPath(context, 'channelId'), 'channel_not_found');
    case 'access_hint_set': {
      const current = channels.find((channel) => channel.channelId === data.channelId);
      if (!current) return invalid(fieldPath(context, 'channelId'), 'channel_not_found');
      return current.accessHint === data.accessHint ? invalid(fieldPath(context, 'accessHint'), 'no_change') : undefined;
    }
    default:
      return undefined;
  }
}

function checkContact(state: ContactState, event: NewEvent, context: Context): Invalid | undefined {
  const { data } = event;
  if (isChannelEvent(event.type)) return checkChannel(state.channels, 'contact', event, context);
  switch (event.type) {
    case 'contact_changed': {
      if (data.name === undefined && data.organizationId === undefined) return invalid(fieldPath(context), 'empty_change');
      const problem = checkName(data, context);
      if (problem) return problem;
      if (data.organizationId === undefined) return undefined;
      if (data.organizationId === state.organizationId) return invalid(fieldPath(context, 'organizationId'), 'no_change');
      return checkReference(context.db, 'organization', data.organizationId, fieldPath(context, 'organizationId'));
    }
    default:
      return undefined;
  }
}

const describedFields = ['name', 'engagementType', 'serviceLine', 'source', 'folder'];

function checkEngagement(state: EngagementState, event: NewEvent, context: Context): Invalid | undefined {
  const { data } = event;
  if (isChannelEvent(event.type)) return checkChannel(state.channels, 'engagement', event, context);
  if (isWorkEvent(event.type)) return checkWork(workView(state, context), event, context);
  switch (event.type) {
    case 'engagement_changed':
      if (describedFields.every((field) => data[field] === undefined)) return invalid(fieldPath(context), 'empty_change');
      return checkName(data, context) ?? checkEnum(data, 'engagementType', crmEnums.engagement_type, context) ?? checkFolderField(data, context);
    case 'stage_changed': {
      const problem = checkEnum(data, 'stage', crmEnums.stage, context);
      if (problem) return problem;
      if (data.stage === 'closed') return invalid(fieldPath(context, 'stage'), 'use_engagement_closed');
      if (state.stage === 'closed') return invalid(fieldPath(context, 'stage'), 'use_engagement_reopened');
      if (data.stage === state.stage) return invalid(fieldPath(context, 'stage'), 'no_change');
      return undefined;
    }
    case 'engagement_closed':
      return (
        checkEnum(data, 'closeReason', crmEnums.close_reason, context) ??
        (state.stage === 'closed' ? invalid('subject.id', 'already_closed') : undefined)
      );
    case 'engagement_reopened':
      if (state.stage !== 'closed') return invalid('subject.id', 'not_closed');
      if (state.hasContract) return invalid('subject.id', 'use_new_engagement');
      return checkEnum(data, 'stage', openStages, context);
    case 'contact_linked':
      return (
        checkEnum(data, 'engagementRole', crmEnums.engagement_role, context) ??
        checkReference(context.db, 'contact', data.contactId, fieldPath(context, 'contactId')) ??
        (linkOf(state, data.contactId) ? invalid(fieldPath(context, 'contactId'), 'already_linked') : undefined)
      );
    case 'engagement_role_changed': {
      const current = linkOf(state, data.contactId);
      if (!current) return invalid(fieldPath(context, 'contactId'), 'not_linked');
      const problem = checkEnum(data, 'engagementRole', crmEnums.engagement_role, context);
      if (problem) return problem;
      return current.engagementRole === data.engagementRole ? invalid(fieldPath(context, 'engagementRole'), 'no_change') : undefined;
    }
    case 'contact_unlinked': {
      if (!linkOf(state, data.contactId)) return invalid(fieldPath(context, 'contactId'), 'not_linked');
      const remaining = state.tasks
        .filter((task) => task.status === 'open' && task.waitingOn === data.contactId)
        .map((task) => task.taskId)
        .sort();
      return remaining.length > 0 ? invalid(fieldPath(context, 'contactId'), 'is_waiting_on', { remaining }) : undefined;
    }
    case 'payment_added': {
      if (isAfterToday(data.date, context)) return invalid(fieldPath(context, 'date'), 'in_future');
      const { netCents, grossCents } = data;
      if (typeof grossCents === 'number' && typeof netCents === 'number' && grossCents < netCents) return invalid(fieldPath(context, 'grossCents'), 'gross_below_net');
      return undefined;
    }
    case 'contract_date_set': {
      const { date } = data;
      if (isAfterToday(date, context)) return invalid(fieldPath(context, 'date'), 'in_future');
      if (typeof date === 'string' && state.becameActiveAt !== null && date > dateIn(state.becameActiveAt, context.timeZone)) {
        return invalid(fieldPath(context, 'date'), 'after_became_active');
      }
      return date === state.givenContractDate ? invalid(fieldPath(context, 'date'), 'no_change') : undefined;
    }
    case 'waiting_on_set':
    case 'waiting_on_cleared':
      return invalid(`events[${String(context.index)}].type`, 'use_change_task');
    default:
      return undefined;
  }
}

export function isAfterToday(date: unknown, context: Context): boolean {
  return typeof date === 'string' && date > todayIn(context.now, context.timeZone);
}

function workView(state: EngagementState, context: Context) {
  return {
    tasks: state.tasks,
    notesInForce: state.notesInForce,
    documents: state.documents,
    folder: state.folder,
    links: state.links,
    contactInError: (contactId: string) => stateOf(context.db, 'contact', contactId)?.state.createdInError === true,
    noteOnEngagement: (noteId: string) => noteEngagementOf(context.db, noteId) === state.id,
  };
}

function linkOf(state: EngagementState, contactId: unknown): EngagementState['links'][number] | undefined {
  return state.links.find((link) => link.contactId === contactId);
}

type VocabularyField = { field: string; vocabulary: Vocabulary; flag: string };

const engagementVocabulary: readonly VocabularyField[] = [
  { field: 'serviceLine', vocabulary: 'service_line', flag: 'confirmNewServiceLine' },
  { field: 'source', vocabulary: 'source', flag: 'confirmNewSource' },
];

const vocabularyFields: Readonly<Record<string, readonly VocabularyField[]>> = {
  engagement_created: engagementVocabulary,
  engagement_changed: engagementVocabulary,
  channel_added: [{ field: 'name', vocabulary: 'channel_name', flag: 'confirmNew' }],
  spend_added: [{ field: 'source', vocabulary: 'source', flag: 'confirmNewSource' }],
};

function writtenValues(written: readonly StoredEvent[], vocabulary: Vocabulary): string[] {
  return written
    .flatMap((event) => (vocabularyFields[event.type] ?? []).filter((entry) => entry.vocabulary === vocabulary).map((entry) => event.data[entry.field]))
    .filter((value): value is string => typeof value === 'string' && value !== '');
}

export function normalizeEvent(event: NewEvent): NewEvent {
  const fields = vocabularyFields[event.type];
  const limited = textLimits[event.type];
  if (!fields && !limited) return event;
  const data = { ...event.data };
  for (const field of Object.keys(limited ?? {})) {
    const value = data[field];
    if (typeof value === 'string') data[field] = normalizeText(value);
  }
  for (const { field } of fields ?? []) {
    const value = data[field];
    if (typeof value === 'string') data[field] = normalize(value);
  }
  return { ...event, data };
}

export function checkLimits(event: NewEvent, context: Context): Invalid | undefined {
  for (const [field, limit] of Object.entries(textLimits[event.type] ?? {})) {
    const value = event.data[field];
    if (typeof value !== 'string') continue;
    if (value.trim() === '' && clearableFields[event.type]?.includes(field) === true) continue;
    const problem = checkText(value, limit);
    if (problem) return invalid(fieldPath(context, field), problem);
  }
  return undefined;
}

export function checkVocabulary(event: NewEvent, context: Context): Invalid | undefined {
  for (const { field, vocabulary, flag } of vocabularyFields[event.type] ?? []) {
    const value = event.data[field];
    if (typeof value !== 'string') continue;
    if (value === '') {
      if (event.type === 'engagement_created') return invalid(fieldPath(context, field), 'empty');
      continue;
    }
    if (event.data[flag] === true) continue;
    const candidates = [...vocabularyValues(context.db, vocabulary, context.voided), ...writtenValues(context.written, vocabulary)];
    if (candidates.includes(value)) continue;
    const near = nearMatches(value, candidates);
    if (near.length > 0) return invalid(fieldPath(context, field), 'near_match', { nearMatches: near });
  }
  return undefined;
}

export function checkEvent(subject: SubjectState | undefined, event: NewEvent, context: Context): Invalid | undefined {
  return checkLimits(event, context) ?? checkRules(subject, event, context) ?? checkVocabulary(event, context);
}

function checkMark(subject: SubjectState, context: Context): Invalid | undefined {
  if (subject.state.createdInError) return invalid('subject.id', 'already_marked');
  const { db } = context;
  const id = subject.state.id;
  if (subject.kind === 'organization') {
    const remaining = [...liveContactsOf(db, id), ...liveEngagementsOf(db, id)].map((record) => record.id).sort();
    if (remaining.length > 0) return invalid('subject.id', 'has_records', { remaining });
  }
  if (subject.kind === 'contact') {
    const remaining = currentEngagementsOf(db, id).map((engagement) => engagement.id).sort();
    if (remaining.length > 0) return invalid('subject.id', 'is_linked', { remaining });
  }
  return undefined;
}

function checkRules(subject: SubjectState | undefined, event: NewEvent, context: Context): Invalid | undefined {
  if (subject === undefined) return checkCreation(event, context);
  if (event.type === 'created_in_error') return checkMark(subject, context);
  if (subject.state.createdInError) return invalid('subject.id', 'created_in_error');
  switch (subject.kind) {
    case 'organization':
      return checkOrganization(subject.state, event, context);
    case 'contact':
      return checkContact(subject.state, event, context);
    case 'engagement':
      return checkEngagement(subject.state, event, context);
  }
}

function asStored(write: Context['write'], event: NewEvent, sequence: number, now: Date): StoredEvent {
  return {
    sequence,
    subject: write.subject,
    type: event.type,
    data: event.data,
    storedAt: now.toISOString(),
    voids: event.voids ?? null,
    voidedBy: null,
  };
}

export function applyWrite(
  write: Context['write'],
  db: Database.Database,
  firstSequence: number,
  now: Date,
  timeZone: string,
): { ok: true; events: NewEvent[] } | Rejection {
  const kind = write.subject.kind;
  if (!isRecordKind(kind)) throw new Error(`no CRM rules for subject kind ${kind}`);
  const existing = row(db, kind, write.subject.id);
  const history: StoredEvent[] = existing ? eventsOf(db, { kind, id: write.subject.id }) : [];
  let start: SubjectState | undefined = existing ? initialSubject(kind, existing) : undefined;
  let subject: SubjectState | undefined = start ? foldFrom(start, history) : undefined;
  let firstVoid: number | undefined;
  let markedInWrite = false;
  const events: NewEvent[] = [];
  const written: StoredEvent[] = [];
  const voided: number[] = [];
  for (const [index, sent] of write.events.entries()) {
    if (isRetiredType(sent.type)) return invalid(`events[${String(index)}].type`, 'retired_type');
    const event = normalizeEvent(sent);
    const context: Context = { db, write, index, written, voided, now, timeZone };
    const stored = asStored(write, event, firstSequence + index, now);
    if (event.voids !== undefined) {
      const target = history.find((candidate) => candidate.sequence === event.voids);
      if (target && isRetiredType(target.type)) return invalid(`events[${String(index)}].voids`, 'retired_type');
      if (markedInWrite) return invalid('subject.id', 'created_in_error');
      if (target && notVoidableTypes.includes(target.type)) return invalid(`events[${String(index)}].voids`, 'creation_not_voidable');
      if (target) target.voidedBy = stored.sequence;
      voided.push(event.voids);
      firstVoid ??= index;
      history.push(stored);
      const previous = subject;
      if (start) subject = foldFrom(start, history);
      const broken = subject && checkInvariants(subject, db);
      if (broken) return invalid(`events[${String(index)}].voids`, broken.rule);
      if (previous?.kind === 'organization' && subject?.kind === 'organization') {
        const problem = checkDomainRestored(previous.state, subject.state, db, `events[${String(index)}].voids`);
        if (problem) return problem;
      }
      events.push(event);
      continue;
    }
    const problem = checkEvent(subject, event, context);
    if (problem) return problem;
    if (event.type === 'created_in_error') markedInWrite = true;
    history.push(stored);
    written.push(stored);
    if (subject === undefined && creationTypes[event.type] === kind) {
      start = initialSubject(kind, rowFromCreation(kind, write.subject.id, stored.sequence, event.data));
      subject = stepSubject(start, stored);
    } else if (subject !== undefined) {
      subject = stepSubject(subject, stored);
    }
    events.push(event);
  }
  if (firstVoid !== undefined && subject !== undefined) {
    const broken = checkInvariants(subject, db);
    if (broken) return invalid(`events[${String(firstVoid)}].voids`, broken.rule);
  }
  return { ok: true, events };
}

function foldFrom(start: SubjectState, events: readonly StoredEvent[]): SubjectState {
  return events.reduce(stepSubject, start);
}
