import type { OpenTask } from '../crm/read.ts';
import type { Invalid } from '../events/domain.ts';
import type { AppendResult, Batch, BatchResult, StoredEvent } from '../events/event-store.ts';
import type { NewEvent, Write } from '../events/validate-write.ts';
import { parseDollars } from '../money/amounts.ts';
import { sourceSlug } from '../money/source.ts';

export type Built = { ok: true; write: Write } | { ok: false; rejection: Invalid };
export type BuiltBatch = { ok: true; batch: Batch } | { ok: false; rejection: Invalid };
export type Input = Record<string, unknown>;
export type CreatedIds = { taskId?: string; noteId?: string; documentId?: string };
export type IntentAccepted = { status: 'accepted'; version: number; events: StoredEvent[]; openTasks?: OpenTask[]; procedure?: string; workBlocks?: string } & CreatedIds;
export type IntentResult = IntentAccepted | Exclude<AppendResult, { status: 'accepted' }>;

const common = ['engagementId', 'version', 'idempotencyKey'];
const taskFields = ['title', 'dueDate', 'deadline', 'waitingOn', 'estimate'];

export const intentInputs: Readonly<Record<string, readonly string[]>> = {
  add_task: [...common, ...taskFields],
  change_task: [...common, 'taskId', ...taskFields],
  close_task: [...common, 'taskId', 'summary', 'nextTask'],
  drop_task: [...common, 'taskId', 'reason'],
  add_note: [...common, 'noteKind', 'text'],
  retire_note: [...common, 'noteId', 'replacement', 'noteKind'],
  add_log_entry: [...common, 'text', 'taskId'],
  add_document: [...common, 'path', 'title'],
  change_document: [...common, 'documentId', 'title'],
  add_spend: ['source', 'version', 'idempotencyKey', 'date', 'amount', 'description', 'confirmNewSource'],
  add_payment: [...common, 'date', 'net', 'gross'],
};

const nested: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  close_task: { nextTask: taskFields },
};

type FieldMap = readonly (string | Readonly<Record<string, string>>)[];

const fieldMaps: Readonly<Record<string, FieldMap>> = {
  add_task: [''],
  change_task: [''],
  close_task: ['', { text: 'summary', taskId: 'taskId' }, 'nextTask.'],
  drop_task: ['', { text: 'reason', taskId: 'taskId' }],
  add_note: [''],
  retire_note: ['', { text: 'replacement', noteKind: 'noteKind' }],
  add_log_entry: [''],
  add_document: [''],
  change_document: [''],
  add_spend: [{ date: 'date', amountCents: 'amount', source: 'source', description: 'description', confirmNewSource: 'confirmNewSource' }],
  add_payment: [{ date: 'date', netCents: 'net', grossCents: 'gross' }],
};

function invalid(field: string, rule: string): Invalid {
  return { status: 'rejected', reason: 'invalid', field, rule };
}

function isRecord(value: unknown): value is Input {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function unknownKey(record: Input, allowed: readonly string[], prefix: string): Invalid | undefined {
  const key = Object.keys(record).find((candidate) => !allowed.includes(candidate));
  return key === undefined ? undefined : invalid(`${prefix}${key}`, 'not_defined');
}

export function checkIntentShape(name: string, input: unknown): Invalid | undefined {
  if (!isRecord(input)) return invalid('input', 'not_object');
  const problem = unknownKey(input, intentInputs[name] ?? [], '');
  if (problem) return problem;
  for (const [field, allowed] of Object.entries(nested[name] ?? {})) {
    const value = input[field];
    if (value === undefined) continue;
    if (!isRecord(value)) return invalid(field, 'not_object');
    const inner = unknownKey(value, allowed, `${field}.`);
    if (inner) return inner;
  }
  return undefined;
}

function given(record: Input, fields: readonly string[]): Input {
  return Object.fromEntries(fields.filter((field) => record[field] !== undefined).map((field) => [field, record[field]]));
}

function engagementWrite(input: Input, events: NewEvent[]): Write {
  const subject = input.engagementId === undefined ? { kind: 'engagement' } : { kind: 'engagement', id: input.engagementId };
  return { subject, ...given(input, ['version', 'idempotencyKey']), events } as Write;
}

function build(name: string, input: unknown, events: (record: Input) => NewEvent[]): Built {
  const problem = checkIntentShape(name, input);
  if (problem) return { ok: false, rejection: problem };
  const record = input as Input;
  return { ok: true, write: engagementWrite(record, events(record)) };
}

function logEntry(text: unknown, taskId: unknown): NewEvent {
  return { type: 'log_entry_added', data: given({ text, taskId }, ['text', 'taskId']) };
}

export function buildAddTask(input: unknown): Built {
  return build('add_task', input, (record) => [{ type: 'task_added', data: given(record, taskFields) }]);
}

export function buildChangeTask(input: unknown): Built {
  return build('change_task', input, (record) => [{ type: 'task_changed', data: given(record, ['taskId', ...taskFields]) }]);
}

export function buildCloseTask(input: unknown): Built {
  return build('close_task', input, (record) => {
    const events: NewEvent[] = [{ type: 'task_closed', data: given(record, ['taskId']) }, logEntry(record.summary, record.taskId)];
    if (isRecord(record.nextTask)) events.push({ type: 'task_added', data: given(record.nextTask, taskFields) });
    return events;
  });
}

export function buildDropTask(input: unknown): Built {
  return build('drop_task', input, (record) => [{ type: 'task_dropped', data: given(record, ['taskId']) }, logEntry(record.reason, record.taskId)]);
}

export function buildAddNote(input: unknown): Built {
  return build('add_note', input, (record) => [{ type: 'note_added', data: given(record, ['noteKind', 'text']) }]);
}

export function buildRetireNote(input: unknown, noteKindOf: (noteId: string) => string | undefined): Built {
  if (isRecord(input) && input.noteKind !== undefined && input.replacement === undefined) return { ok: false, rejection: invalid('noteKind', 'not_allowed') };
  return build('retire_note', input, (record) => {
    const events: NewEvent[] = [{ type: 'note_retired', data: given(record, ['noteId']) }];
    if (record.replacement === undefined) return events;
    const noteKind = record.noteKind ?? (typeof record.noteId === 'string' ? noteKindOf(record.noteId) : undefined);
    if (noteKind === undefined) return events;
    events.push({ type: 'note_added', data: { noteKind, text: record.replacement } });
    return events;
  });
}

export function buildAddLogEntry(input: unknown): Built {
  return build('add_log_entry', input, (record) => [{ type: 'log_entry_added', data: given(record, ['text', 'taskId']) }]);
}

export function buildAddDocument(input: unknown): Built {
  return build('add_document', input, (record) => [{ type: 'document_added', data: given(record, ['path', 'title']) }]);
}

export function buildChangeDocument(input: unknown): Built {
  return build('change_document', input, (record) => [{ type: 'document_changed', data: given(record, ['documentId', 'title']) }]);
}

function cents(record: Input, field: string, into: string, data: Input): Invalid | undefined {
  const value = record[field];
  if (value === undefined) return undefined;
  const parsed = typeof value === 'string' ? parseDollars(value) : undefined;
  if (parsed === undefined) return invalid(field, 'wrong_kind');
  data[into] = parsed;
  return undefined;
}

export function buildAddSpend(input: unknown): Built {
  const problem = checkIntentShape('add_spend', input);
  if (problem) return { ok: false, rejection: problem };
  const record = input as Input;
  const { source } = record;
  if (source === undefined) return { ok: false, rejection: invalid('source', 'missing') };
  if (typeof source !== 'string') return { ok: false, rejection: invalid('source', 'wrong_kind') };
  const slug = sourceSlug(source);
  if (slug === '') return { ok: false, rejection: invalid('source', 'empty') };
  const data: Input = given(record, ['date']);
  const refused = cents(record, 'amount', 'amountCents', data);
  if (refused) return { ok: false, rejection: refused };
  Object.assign(data, given(record, ['source', 'description']), record.confirmNewSource === true ? { confirmNewSource: true } : {});
  const write = { subject: { kind: 'source', id: slug }, ...given(record, ['version', 'idempotencyKey']), events: [{ type: 'spend_added', data }] };
  return { ok: true, write: write as Write };
}

export function buildAddPayment(input: unknown): Built {
  const problem = checkIntentShape('add_payment', input);
  if (problem) return { ok: false, rejection: problem };
  const record = input as Input;
  const data: Input = given(record, ['date']);
  const refused = cents(record, 'net', 'netCents', data) ?? cents(record, 'gross', 'grossCents', data);
  if (refused) return { ok: false, rejection: refused };
  return { ok: true, write: engagementWrite(record, [{ type: 'payment_added', data }]) };
}

const eventPath = /^events\[(\d+)\](?:\.(type|data|voids)(?:\.(\w+))?)?$/;

export function mapRejectedField(name: string, field: string): string {
  if (field === 'subject.id') return name === 'add_spend' ? 'source' : 'engagementId';
  if (field === 'version' || field === 'idempotencyKey') return field;
  const match = eventPath.exec(field);
  if (!match) return 'input';
  const [, index, part, inner] = match;
  if (part === undefined) return 'taskId';
  if (part !== 'data' || inner === undefined) return 'input';
  const entry = fieldMaps[name]?.[Number(index)];
  if (entry === undefined) return 'input';
  if (typeof entry === 'string') return `${entry}${inner}`;
  return entry[inner] ?? 'input';
}

const createdBy: Readonly<Record<string, { key: keyof CreatedIds; prefix: string }>> = {
  task_added: { key: 'taskId', prefix: 'tsk' },
  note_added: { key: 'noteId', prefix: 'nte' },
  document_added: { key: 'documentId', prefix: 'doc' },
};

export function createdIds(events: readonly StoredEvent[]): CreatedIds {
  const ids: CreatedIds = {};
  for (const event of events) {
    const created = createdBy[event.type];
    if (created) ids[created.key] = `${created.prefix}_${String(event.sequence)}`;
  }
  return ids;
}

export function toIntentResult(name: string, result: AppendResult, openTasksAt: (version: number) => OpenTask[]): IntentResult {
  if (result.status === 'accepted') {
    const shaped: IntentAccepted = { status: 'accepted', version: result.version, events: result.events, ...createdIds(result.events) };
    return name === 'close_task' ? { ...shaped, openTasks: openTasksAt(result.version) } : shaped;
  }
  if (result.reason === 'invalid') return { ...result, field: mapRejectedField(name, result.field) };
  return result;
}

const checkKeys = ['subject', 'version', 'channelIds'];

export function buildMarkChannelChecked(input: unknown): BuiltBatch {
  const fail = (field: string, rule: string): BuiltBatch => ({ ok: false, rejection: invalid(field, rule) });
  if (!isRecord(input)) return fail('input', 'not_object');
  const unknown = unknownKey(input, ['idempotencyKey', 'checks'], '');
  if (unknown) return { ok: false, rejection: unknown };
  if (input.checks === undefined) return fail('checks', 'missing');
  if (!Array.isArray(input.checks)) return fail('checks', 'wrong_kind');
  const subjects: string[] = [];
  const writes: Batch['writes'] = [];
  for (const [index, check] of (input.checks as unknown[]).entries()) {
    const at = `checks[${String(index)}]`;
    if (!isRecord(check)) return fail(at, 'not_object');
    const inner = unknownKey(check, checkKeys, `${at}.`);
    if (inner) return { ok: false, rejection: inner };
    const subject = JSON.stringify(check.subject);
    if (subjects.includes(subject)) return fail(`${at}.subject`, 'named_twice');
    subjects.push(subject);
    if (!Array.isArray(check.channelIds)) return fail(`${at}.channelIds`, check.channelIds === undefined ? 'missing' : 'wrong_kind');
    const channelIds = check.channelIds as unknown[];
    const repeated = channelIds.findIndex((channelId, position) => channelIds.indexOf(channelId) !== position);
    if (repeated !== -1) return fail(`${at}.channelIds[${String(repeated)}]`, 'named_twice');
    writes.push({
      ...given(check, ['subject', 'version']),
      events: channelIds.map((channelId) => ({ type: 'channel_checked', data: { channelId } })),
    } as unknown as Batch['writes'][number]);
  }
  return { ok: true, batch: { ...given(input, ['idempotencyKey']), writes } as unknown as Batch };
}

const batchPath = /^writes\[(\d+)\](?:\.(.+))?$/;
const batchEventPath = /^events\[(\d+)\](?:\.(type|data)(?:\.(\w+))?)?$/;

export function mapBatchField(field: string): string {
  if (field === 'idempotencyKey') return field;
  const match = batchPath.exec(field);
  if (!match) return 'input';
  const [, index, rest] = match;
  const at = `checks[${String(index)}]`;
  if (rest === undefined) return at;
  if (rest === 'subject' || rest === 'subject.id' || rest === 'subject.kind' || rest === 'version') return `${at}.${rest}`;
  if (rest === 'events') return `${at}.channelIds`;
  const event = batchEventPath.exec(rest);
  if (!event) return at;
  const [, position, part, inner] = event;
  if (part === 'type') return `${at}.subject.kind`;
  if (part === 'data' && inner === 'channelId') return `${at}.channelIds[${String(position)}]`;
  return `${at}.channelIds`;
}

export function toBatchResult(result: BatchResult): BatchResult {
  if (result.status === 'rejected' && result.reason === 'invalid') return { ...result, field: mapBatchField(result.field) };
  return result;
}

export type IntentLookups = { noteKindOf(noteId: string): string | undefined };

const builders: Readonly<Record<string, (input: unknown, lookups: IntentLookups) => Built | BuiltBatch>> = {
  add_task: buildAddTask,
  change_task: buildChangeTask,
  close_task: buildCloseTask,
  drop_task: buildDropTask,
  add_note: buildAddNote,
  retire_note: (input, lookups) => buildRetireNote(input, (noteId) => lookups.noteKindOf(noteId)),
  add_log_entry: buildAddLogEntry,
  add_document: buildAddDocument,
  change_document: buildChangeDocument,
  add_spend: buildAddSpend,
  add_payment: buildAddPayment,
  mark_channel_checked: buildMarkChannelChecked,
};

export const intentNames: readonly string[] = Object.keys(builders);

export function buildIntent(name: string, input: unknown, lookups: IntentLookups): Built | BuiltBatch {
  const builder = builders[name];
  if (!builder) return { ok: false, rejection: invalid('operation', 'unknown') };
  return builder(input, lookups);
}
