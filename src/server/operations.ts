import { readdirSync } from 'node:fs';
import type Database from 'better-sqlite3';
import { addEngagementResult, buildAddEngagement } from '../core/crm/add-engagement.ts';
import type { AddEngagementAccepted } from '../core/crm/add-engagement.ts';
import { noteKindOf, stateAt } from '../core/crm/lookups.ts';
import { openTasksOf, readSubject } from '../core/crm/read.ts';
import type { OpenTask, SubjectRead } from '../core/crm/read.ts';
import { openStages } from '../core/crm/enums.ts';
import { recordKinds } from '../core/crm/event-types.ts';
import { engagementBrief } from '../core/daily/brief.ts';
import type { BriefResult } from '../core/daily/brief.ts';
import { oldestBackupDate, takeBackup } from '../core/daily/backup.ts';
import { calendarFor, dateIn } from '../core/daily/calendar.ts';
import { notPulled, readPulls } from '../core/daily/pulls.ts';
import { compact } from '../core/daily/compact.ts';
import { dayListNow, standup } from '../core/daily/standup.ts';
import type { StandupResult } from '../core/daily/standup.ts';
import { domainEnums } from '../core/enums.ts';
import { shippedEventTypes } from '../core/events/index.ts';
import { isRetiredType } from '../core/lead/event-types.ts';
import { subjectKinds } from '../core/events/subject.ts';
import type { AppendResult, BatchResult, EventStore, RejectionEntry, StoredEvent, Subject } from '../core/events/index.ts';
import { buildAddDocument, buildAddLogEntry, buildAddPayment, buildAddSpend, buildMarkChannelChecked, toBatchResult, buildAddNote, buildAddTask, buildChangeDocument, buildChangeTask, buildCloseTask, buildDropTask, buildRetireNote, toIntentResult } from '../core/work/intents.ts';
import type { Built, IntentResult } from '../core/work/intents.ts';
import { dollarPattern } from '../core/money/amounts.ts';
import { acquisitionReport } from '../core/money/report.ts';
import type { AcquisitionReport } from '../core/money/report.ts';
import { isValidDate } from '../core/events/event-type.ts';
import { runComposed } from '../core/events/composed.ts';
import type { ComposedRejection } from '../core/events/composed.ts';
import { search } from '../core/crm/search.ts';
import type { SearchResult } from '../core/crm/search.ts';
import { appendEventsInputSchema } from './input-schema.ts';
import type { ProcessTexts } from './process.ts';

export type JsonSchema = Record<string, unknown>;

export type OperationResult =
  | AppendResult
  | IntentResult
  | BatchResult
  | StandupResult
  | MarkCheckedResult
  | BriefResult
  | AcquisitionReport
  | AddEngagementAccepted
  | SearchResult
  | ComposedRejection
  | { status: 'ok'; events: StoredEvent[]; version: number }
  | { status: 'ok'; subject: Subject; version: number; state: SubjectRead }
  | { status: 'failed'; reason: 'not_stored' };

export type MarkCheckedResult = Extract<BatchResult, { status: 'accepted' }> & { dayList: unknown[]; total?: unknown; unchecked?: unknown[] };

export type Invalid = Extract<OperationResult, { reason: 'invalid' }>;

export type Procedures = { standup: string; closeTask: string; workBlocks: string; endBlocks: string };

export type Core = {
  store: EventStore;
  db: Database.Database;
  logRejection?: (entry: RejectionEntry) => void;
  now: () => Date;
  timeZone: string;
  procedures: Procedures;
  backupDir?: string;
  pullsPath?: string;
  authRequired?: boolean;
};

export const placeholderProcedures: Procedures = { standup: 'x'.repeat(1900), closeTask: 'x'.repeat(600), workBlocks: 'x'.repeat(2400), endBlocks: 'x'.repeat(450) };

export type Operation = {
  name: string;
  description: string;
  inputSchema: JsonSchema;
  rejectionsLoggedByCore?: boolean;
  run(core: Core, input: unknown): OperationResult;
};

export type OperationDescription = { name: string; description: string; inputSchema: JsonSchema };

export type RunContext = {
  core: Core;
  operations: readonly Operation[];
  logRejection: (entry: RejectionEntry) => void;
  process?: ProcessTexts;
};

const logTextLimit = 128;

export function invalid(field: string, rule: string): Invalid {
  return { status: 'rejected', reason: 'invalid', field, rule };
}

export function isErrorResult(result: OperationResult): boolean {
  return result.status === 'rejected' || result.status === 'failed';
}

export function describeOperation(operation: Operation): OperationDescription {
  return { name: operation.name, description: operation.description, inputSchema: operation.inputSchema };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function subjectOf(input: unknown): RejectionEntry['subject'] {
  const subject = isRecord(input) ? input.subject : undefined;
  if (isRecord(subject) && typeof subject.kind === 'string' && typeof subject.id === 'string') {
    return { kind: subject.kind.slice(0, logTextLimit), id: subject.id.slice(0, logTextLimit) };
  }
  return null;
}

export function logDoorRejection(
  logRejection: (entry: RejectionEntry) => void,
  result: Invalid,
  input: unknown,
): void {
  try {
    logRejection({
      time: new Date().toISOString(),
      reason: 'invalid',
      detail: `${result.field}: ${result.rule}`,
      subject: subjectOf(input),
      eventTypes: [],
      idempotencyKey: null,
    });
  } catch {
    // a log that cannot be written must not hide the rejection
  }
}

const readFields = [
  { prefix: 'subject.kind', rule: 'wrong_kind' },
  { prefix: 'subject.id', rule: 'wrong_kind' },
  { prefix: 'after', rule: 'wrong_kind' },
];

function readEvents(core: Core, input: unknown): OperationResult {
  if (!isRecord(input) || !isRecord(input.subject)) return invalid('subject', 'not_object');
  const subject = input.subject as { kind: never; id: never };
  try {
    const read = core.store.read(subject, { after: input.after as number | undefined });
    return { status: 'ok', events: read.events, version: read.version };
  } catch (error) {
    const field = error instanceof TypeError ? readFields.find((candidate) => error.message.startsWith(candidate.prefix)) : undefined;
    if (!field) throw error;
    return invalid(field.prefix, field.rule);
  }
}

const subjectSchema = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: subjectKinds },
    id: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,64}$' },
  },
  required: ['kind', 'id'],
};

const idPattern = '^[A-Za-z0-9_-]{1,64}$';
const dateSchema = { type: 'string', format: 'date' };
const estimateSchema = { type: 'integer', minimum: 5, maximum: 480 };
const taskInput = {
  title: { type: 'string' },
  dueDate: dateSchema,
  deadline: { type: 'boolean' },
  waitingOn: { type: 'string', pattern: idPattern },
  estimate: estimateSchema,
};
const estimateHint = ' Propose an estimate in minutes and let the owner confirm it.';

function intentSchema(properties: Record<string, JsonSchema>, required: readonly string[]): JsonSchema {
  return {
    type: 'object',
    properties: {
      engagementId: { type: 'string', pattern: idPattern },
      version: { type: 'integer', minimum: 0 },
      idempotencyKey: { type: 'string', minLength: 1, maxLength: 128 },
      ...properties,
    },
    required: ['engagementId', 'version', 'idempotencyKey', ...required],
    additionalProperties: false,
  };
}

function openTasksAt(db: Database.Database, engagementId: unknown): (version: number) => OpenTask[] {
  return (version) => {
    const found = typeof engagementId === 'string' ? stateAt(db, 'engagement', engagementId, version) : undefined;
    return found?.kind === 'engagement' ? openTasksOf(db, found.state) : [];
  };
}

function servedTexts(name: string, events: readonly StoredEvent[], { closeTask, workBlocks, endBlocks }: Procedures): { procedure?: string; workBlocks?: string } {
  if (name === 'add_task' || name === 'change_task') return { workBlocks };
  if (name === 'drop_task') return { workBlocks: endBlocks };
  if (name !== 'close_task') return {};
  const hasNextTask = events.some((event) => event.type === 'task_added');
  return { procedure: closeTask, workBlocks: hasNextTask ? `${endBlocks}\n\n${workBlocks}` : endBlocks };
}

function intent(name: string, description: string, inputSchema: JsonSchema, build: (input: unknown, core: Core) => Built): Operation {
  return {
    name,
    description,
    inputSchema,
    rejectionsLoggedByCore: true,
    run(core, input) {
      const built = build(input, core);
      if (!built.ok) {
        if (core.logRejection) logDoorRejection(core.logRejection, built.rejection, input);
        return built.rejection;
      }
      const engagementId = isRecord(input) ? input.engagementId : undefined;
      const result = toIntentResult(name, core.store.append(built.write), openTasksAt(core.db, engagementId));
      return result.status === 'accepted' ? { ...result, ...servedTexts(name, result.events, core.procedures) } : result;
    },
  };
}

const dollarSchema = { type: 'string', pattern: dollarPattern };

const addSpend: Operation = {
  name: 'add_spend',
  description:
    "Records money paid to get clients from one source, such as connects or ads, in USD: a date, an amount, the source and a short description. Not for general tools or expenses. Cite the source's version from `acquisition_report` (0 for a new source). Use when the owner tells you he paid for something whose only purpose is getting clients. To correct one, void it with `append_events` and add it again.",
  inputSchema: {
    type: 'object',
    properties: {
      source: { type: 'string' },
      version: { type: 'integer', minimum: 0 },
      idempotencyKey: { type: 'string', minLength: 1, maxLength: 128 },
      date: dateSchema,
      amount: dollarSchema,
      description: { type: 'string' },
      confirmNewSource: { type: 'boolean' },
    },
    required: ['source', 'version', 'idempotencyKey', 'date', 'amount', 'description'],
    additionalProperties: false,
  },
  rejectionsLoggedByCore: true,
  run(core, input) {
    const built = buildAddSpend(input);
    if (!built.ok) {
      if (core.logRejection) logDoorRejection(core.logRejection, built.rejection, input);
      return built.rejection;
    }
    const result = toIntentResult('add_spend', core.store.append(built.write), () => []);
    return result.status === 'accepted' ? { ...result, subject: built.write.subject as Subject } : result;
  },
};

const keySchema = { type: 'string', minLength: 1, maxLength: 120 };
const channelSchema = { type: 'object', properties: { name: { type: 'string' }, value: { type: 'string' } }, required: ['name', 'value'], additionalProperties: false };

function logShape(core: Core, rejection: Invalid, input: unknown): Invalid {
  if (core.logRejection) logDoorRejection(core.logRejection, rejection, input);
  return rejection;
}

const channelNameSchema = { ...channelSchema, properties: { ...channelSchema.properties, confirmNew: { type: 'boolean' } } };

const addEngagement: Operation = {
  name: 'add_engagement',
  description:
    "Registers a client in one write: the organization, its contact and the engagement, with an optional first task and first log entry. Call `search` first and use the exact IDs it returns for an organization or contact that exists, with the organization's version; give a name only for a new one. The contact is linked as `client`, and the stage is `conversation` unless another open stage is given. Rejected when the organization is marked do not contact or already has an open engagement in that service line. Before a new client is registered, ask the owner whether its NDA forbids storing its data at a third party. Use when the owner has a new client, or new work in another service line for one he has." +
    estimateHint,
  inputSchema: {
    type: 'object',
    properties: {
      idempotencyKey: keySchema,
      organization: {
        oneOf: [
          { type: 'object', properties: { id: { type: 'string', pattern: idPattern }, version: { type: 'integer', minimum: 0 } }, required: ['id', 'version'], additionalProperties: false },
          { type: 'object', properties: { name: { type: 'string' }, website: { type: 'string' } }, required: ['name'], additionalProperties: false },
        ],
      },
      contact: {
        oneOf: [
          { type: 'object', properties: { id: { type: 'string', pattern: idPattern } }, required: ['id'], additionalProperties: false },
          { type: 'object', properties: { name: { type: 'string' }, channel: channelNameSchema }, required: ['name'], additionalProperties: false },
        ],
      },
      engagement: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          engagementType: { type: 'string', enum: domainEnums.engagement_type },
          serviceLine: { type: 'string' },
          source: { type: 'string' },
          confirmNewServiceLine: { type: 'boolean' },
          confirmNewSource: { type: 'boolean' },
          stage: { type: 'string', enum: openStages },
        },
        required: ['name', 'engagementType', 'serviceLine', 'source'],
        additionalProperties: false,
      },
      task: {
        type: 'object',
        properties: { title: taskInput.title, dueDate: taskInput.dueDate, deadline: taskInput.deadline, estimate: taskInput.estimate },
        required: ['title'],
        additionalProperties: false,
      },
      logEntry: { type: 'string' },
    },
    required: ['idempotencyKey', 'organization', 'contact', 'engagement'],
    additionalProperties: false,
  },
  rejectionsLoggedByCore: true,
  run(core, input) {
    const plan = buildAddEngagement(core.db, input);
    if (!plan.ok) return logShape(core, plan.rejection, input);
    const result = runComposed(core.store, plan);
    return result.ok ? addEngagementResult(core.db, plan, result.steps) : result.rejection;
  },
};

const searchOperation: Operation = {
  name: 'search',
  description:
    'Searches organizations and contacts by a name or part of one, a website, or a channel value such as an email or a profile link, and returns at most 10 candidates with their version, open engagements and do-not-contact mark. It never picks one: show the candidates to the owner when more than one could be the company. Use when you are about to register a client, and whenever you need to know whether a company or person is already in DevOS.',
  inputSchema: { type: 'object', properties: { text: { type: 'string', minLength: 1, maxLength: 200 } }, required: ['text'], additionalProperties: false },
  run: (core, input) => search(core.db, input),
};

const intentOperations: readonly Operation[] = [
  intent(
    'add_task',
    "Adds an open task to an engagement, with an optional due date, deadline flag, estimate and the linked contact it waits on. Cite the engagement's version. Use when the owner commits to a next piece of work on an engagement." + estimateHint,
    intentSchema(taskInput, ['title']),
    buildAddTask,
  ),
  intent(
    'change_task',
    "Changes an open task's title, due date, deadline flag, estimate or the contact it waits on; send only the fields that change, and null to remove a due date, an estimate or a waiting on. Cite the engagement's version. Use when a task's plan or blocker changes." + estimateHint,
    intentSchema(
      {
        taskId: { type: 'string', pattern: idPattern },
        title: { type: 'string' },
        dueDate: { type: ['string', 'null'], format: 'date' },
        deadline: { type: 'boolean' },
        waitingOn: { type: ['string', 'null'], pattern: idPattern },
        estimate: { type: ['integer', 'null'], minimum: 5, maximum: 480 },
      },
      ['taskId'],
    ),
    buildChangeTask,
  ),
  intent(
    'close_task',
    "Closes an open task with a summary of what was done, which is stored as the engagement's log entry, and optionally adds the next task, all in one write. Cite the engagement's version. Use when a task is finished." + estimateHint,
    intentSchema(
      {
        taskId: { type: 'string', pattern: idPattern },
        summary: { type: 'string' },
        nextTask: { type: 'object', properties: taskInput, required: ['title'], additionalProperties: false },
      },
      ['taskId', 'summary'],
    ),
    buildCloseTask,
  ),
  intent(
    'drop_task',
    "Drops an open task that will not be done, with the reason, which is stored as the engagement's log entry, in one write. Cite the engagement's version. Use when a task is no longer needed.",
    intentSchema({ taskId: { type: 'string', pattern: idPattern }, reason: { type: 'string' } }, ['taskId', 'reason']),
    buildDropTask,
  ),
  intent(
    'add_note',
    "Adds a note in force to an engagement: a rule, decision, contract term, recurring arrangement or access detail, at most 280 characters. A note never changes; retire it instead. Cite the engagement's version. Use when the owner learns something about the engagement that should hold until it is replaced.",
    intentSchema({ noteKind: { type: 'string', enum: domainEnums.note_kind }, text: { type: 'string' } }, ['noteKind', 'text']),
    buildAddNote,
  ),
  intent(
    'retire_note',
    "Retires a note in force, and optionally adds its replacement in the same write; the replacement keeps the retired note's kind unless noteKind is given. Cite the engagement's version. Use when a note no longer holds or must be reworded.",
    intentSchema(
      { noteId: { type: 'string', pattern: idPattern }, replacement: { type: 'string' }, noteKind: { type: 'string', enum: domainEnums.note_kind } },
      ['noteId'],
    ),
    (input, core) => buildRetireNote(input, (noteId) => noteKindOf(core.db, noteId)),
  ),
  intent(
    'add_log_entry',
    "Adds a log entry to an engagement: free text of at most 600 characters, optionally naming the task it is about. A log entry is never edited; void it to correct a mistake. Cite the engagement's version. Use when something was done, sent, decided or interrupted on an engagement, at that moment.",
    intentSchema({ text: { type: 'string' }, taskId: { type: 'string', pattern: idPattern } }, ['text']),
    buildAddLogEntry,
  ),
  intent(
    'add_document',
    "Registers a file in the engagement folder by its path relative to that folder, with a one-line title; DevOS stores the path, never the content. The file must exist inside the folder. Cite the engagement's version. Use when the owner saves a proposal, a meeting summary or any other file for an engagement.",
    intentSchema({ path: { type: 'string' }, title: { type: 'string' } }, ['path', 'title']),
    buildAddDocument,
  ),
  intent(
    'change_document',
    "Corrects the title of a registered document; its path and ID stay the same, and the earlier title stays in the history. Cite the engagement's version. Use when a document's title is wrong or no longer true, for example when it names a status that changed. To undo a correction, void it with `append_events`.",
    intentSchema({ documentId: { type: 'string', pattern: idPattern }, title: { type: 'string' } }, ['documentId', 'title']),
    buildChangeDocument,
  ),
  addSpend,
  intent(
    'add_payment',
    "Records money received on an engagement, in USD: a date, the net amount and, when known, the gross amount. Cite the engagement's version. Use when the owner tells you he was paid. If you notice a payment while checking a channel, propose it to the owner and record it only once he confirms it. To correct one, void it with `append_events` and add it again.",
    intentSchema({ date: dateSchema, net: dollarSchema, gross: dollarSchema }, ['date', 'net']),
    buildAddPayment,
  ),
  {
    name: 'mark_channel_checked',
    description:
      "Marks one or more channels as checked now, on contacts and engagements, in one write; each entry names a subject, the version you read for it and the channels you checked there. The time is the server's. Its result is the final day list, ordered again, with the tasks closed today, Next due and the summary of the other tasks that wait on a contact, and the channels still not checked today. Use when the owner has gone through a channel's messages, for example during the standup.",
    inputSchema: {
      type: 'object',
      properties: {
        idempotencyKey: { type: 'string', minLength: 1, maxLength: 128 },
        checks: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            properties: {
              subject: {
                type: 'object',
                properties: { kind: { type: 'string', enum: ['contact', 'engagement'] }, id: { type: 'string', pattern: idPattern } },
                required: ['kind', 'id'],
              },
              version: { type: 'integer', minimum: 0 },
              channelIds: { type: 'array', minItems: 1, items: { type: 'string', pattern: idPattern } },
            },
            required: ['subject', 'version', 'channelIds'],
            additionalProperties: false,
          },
        },
      },
      required: ['idempotencyKey', 'checks'],
      additionalProperties: false,
    },
    rejectionsLoggedByCore: true,
    run(core, input) {
      const built = buildMarkChannelChecked(input);
      if (!built.ok) {
        if (core.logRejection) logDoorRejection(core.logRejection, built.rejection, input);
        return built.rejection;
      }
      const result = toBatchResult(core.store.appendBatch(built.batch));
      if (result.status !== 'accepted') return result;
      const added = compact(dayListNow(core.db, core.now(), core.timeZone), { keep: ['dayList'] });
      return { ...result, dayList: [], ...added };
    },
  },
];

const reportKeys = ['from', 'to'];

function reportOperation(core: Core, input: unknown): OperationResult {
  const record = input ?? {};
  if (!isRecord(record)) return invalid('input', 'not_object');
  const unknown = Object.keys(record).find((key) => !reportKeys.includes(key));
  if (unknown !== undefined) return invalid(unknown, 'not_defined');
  const bounds: { from: string | null; to: string | null } = { from: null, to: null };
  for (const key of ['from', 'to'] as const) {
    const value = record[key];
    if (value === undefined) continue;
    if (typeof value !== 'string' || !isValidDate(value)) return invalid(key, 'wrong_kind');
    bounds[key] = value;
  }
  if (bounds.from !== null && bounds.to !== null && bounds.from > bounds.to) return invalid('from', 'from_after_to');
  return acquisitionReport(core.db, bounds, core.timeZone);
}

function standupOperation(core: Core, input: unknown): OperationResult {
  if (input !== undefined && input !== null) {
    if (!isRecord(input)) return invalid('input', 'not_object');
    const key = Object.keys(input)[0];
    if (key !== undefined) return invalid(key, 'not_defined');
  }
  const instant = core.now();
  const today = calendarFor(instant, core.timeZone).today;
  const backup = core.backupDir === undefined ? undefined : takeBackup(core.db, core.backupDir, today);
  return standup(core.db, { now: () => instant, timeZone: core.timeZone, procedure: core.procedures.standup, workBlocks: core.procedures.workBlocks, backupFailed: backup?.status === 'failed', notPulled: pullAlert(core, today) });
}

function backupNames(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function pullAlert(core: Core, today: string): ReturnType<typeof notPulled> {
  if (core.authRequired !== true || core.pullsPath === undefined || core.backupDir === undefined) return null;
  const pulled = readPulls(core.pullsPath);
  return notPulled({
    lastPulled: pulled === null ? null : dateIn(pulled.pulledAt, core.timeZone),
    oldestBackup: oldestBackupDate(backupNames(core.backupDir)),
    today,
    required: true,
  });
}

export const operations: readonly Operation[] = [
  {
    name: 'append_events',
    description:
      'Appends one or more events to one subject: an organization, contact, engagement or source. Cite the version you last read and an idempotency key. To create a record, send `subject` with only `kind`, version 0, and the record\'s `*_created` event first; the result carries the new ID. Use when you need to record anything: a new record, a stage change, a close or reopen, a contact linked or unlinked, a waiting on, a channel, a contract date (`contract_date_set`), voiding a spend or payment, or a correction. On an organization: `website_set` and `do_not_contact_set`. To register a client, use `add_engagement`. Read the subject first with `read_subject` to get its state and version.',
    inputSchema: appendEventsInputSchema(shippedEventTypes.filter((type) => !isRetiredType(type.name)), domainEnums),
    rejectionsLoggedByCore: true,
    run: (core, input) => core.store.append(input),
  },
  {
    name: 'read_events',
    description:
      "Reads the events of one subject in order, optionally only those after a version, and returns the subject's current version. Use when you need a subject's history or the version to cite in a write.",
    inputSchema: {
      type: 'object',
      properties: { subject: subjectSchema, after: { type: 'integer', minimum: 0 } },
      required: ['subject'],
    },
    run: readEvents,
  },
  {
    name: 'read_subject',
    description:
      'Reads one organization, contact or engagement by its exact ID and returns its current state, computed from its events, with its version. Use when you need what a record is now (its stage, its contacts and their roles, who it is waiting on, its channels) or the version to cite in your next write.',
    inputSchema: {
      type: 'object',
      properties: {
        subject: {
          type: 'object',
          properties: {
            kind: { type: 'string', enum: recordKinds },
            id: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,64}$' },
          },
          required: ['kind', 'id'],
        },
      },
      required: ['subject'],
    },
    run: (core, input) => readSubject(core.db, isRecord(input) ? input.subject : undefined),
  },
  addEngagement,
  ...intentOperations,
  searchOperation,
  {
    name: 'standup',
    description:
      'Reads the day list, the tasks closed today, Next due, the summary of the other tasks that wait on a contact, one block per open engagement and the alerts, with the standup procedure to follow. Use when the owner says standup or starts his day, and when he says status or asks how his day is going, in any language.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: standupOperation,
  },
  {
    name: 'engagement_brief',
    description:
      "Reads one engagement by its exact ID to work on it: its state and version, open tasks with today's levels, linked contacts with roles and channels, notes in force, the 10 newest log entries and the 20 newest documents. An engagement with no folder has no `folder` and no `documents`. Use when the owner picks an engagement to work on.",
    inputSchema: { type: 'object', properties: { engagementId: { type: 'string', pattern: idPattern } }, required: ['engagementId'], additionalProperties: false },
    run: (core, input) => engagementBrief(core.db, input, { now: core.now, timeZone: core.timeZone }),
  },
  {
    name: 'acquisition_report',
    description:
      'Reads, per source, the money spent to get clients, prospects, acquisitions, acquisition cost, net received and ROI, for all time or for a period given by from and to dates. Use when the owner asks whether getting clients is paying off or what a client costs. Each source row carries the version `add_spend` cites.',
    inputSchema: { type: 'object', properties: { from: dateSchema, to: dateSchema }, additionalProperties: false },
    run: reportOperation,
  },
];

export function runOperation(context: RunContext, name: string, input: unknown): OperationResult {
  const operation = context.operations.find((candidate) => candidate.name === name);
  if (!operation) {
    const result = invalid('operation', 'unknown');
    logDoorRejection(context.logRejection, result, input);
    return result;
  }
  const result = operation.run({ ...context.core, logRejection: context.logRejection }, input);
  if (result.status === 'rejected' && result.reason === 'invalid' && operation.rejectionsLoggedByCore !== true) {
    logDoorRejection(context.logRejection, result, input);
  }
  return result;
}
