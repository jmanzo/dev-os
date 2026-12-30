import type Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { canonicalJson, writeFingerprint } from './canonical.ts';
import type { Domain } from './domain.ts';
import { assertRegistry } from './event-type.ts';
import type { EventType } from './event-type.ts';
import type { RejectionEntry } from './rejection-log.ts';
import { checkSubjectId, isSubjectKind } from './subject.ts';
import type { Subject, SubjectKind } from './subject.ts';
import { validateWrite } from './validate-write.ts';
import type { NewEvent, Write } from './validate-write.ts';

export type StoredEvent = {
  sequence: number;
  subject: Subject;
  type: string;
  data: Record<string, unknown>;
  storedAt: string;
  voids: number | null;
  voidedBy: number | null;
};

export type AppendResult =
  | { status: 'accepted'; events: StoredEvent[]; version: number }
  | {
      status: 'rejected';
      reason: 'invalid';
      field: string;
      rule: string;
      nearMatches?: string[];
      remaining?: string[];
    }
  | { status: 'rejected'; reason: 'stale'; version: number; events: StoredEvent[]; more: boolean; index?: number; subject?: Subject }
  | { status: 'rejected'; reason: 'key_conflict' }
  | {
      status: 'rejected';
      reason: 'void_not_allowed';
      voids: number;
      case: 'not_found' | 'other_subject' | 'is_void' | 'already_voided';
    };

export type ReadResult = { events: StoredEvent[]; version: number };

export type SubjectVersion = { subject: Subject; version: number };
export type BatchResult = { status: 'accepted'; events: StoredEvent[]; versions: SubjectVersion[] } | Exclude<AppendResult, { status: 'accepted' }>;
export type BatchWrite = { subject: Subject; version: number; events: NewEvent[] };
export type Batch = { idempotencyKey: string; writes: BatchWrite[] };

export type Accepted = { events: StoredEvent[]; version: number };
export type StepsResult =
  | { status: 'accepted'; steps: Accepted[] }
  | (Exclude<AppendResult, { status: 'accepted' }> & { step?: number; subject?: Subject });
export type Step = (earlier: Accepted[]) => unknown;
export type BeforeSteps = { check?: () => Rejection | undefined; cited?: SubjectVersion };

export type EventStore = {
  append(write: unknown): AppendResult;
  appendBatch(batch: unknown): BatchResult;
  appendSteps(idempotencyKey: string, steps: readonly Step[], before?: BeforeSteps): StepsResult;
  read(subject: Subject, options?: { after?: number }): ReadResult;
};

type EventRow = {
  sequence: number;
  subject_kind: SubjectKind;
  subject_id: string;
  event_type: string;
  data: string;
  stored_at: string;
  voids: number | null;
  voided_by: number | null;
};

type VoidCase = 'not_found' | 'other_subject' | 'is_void' | 'already_voided';
type Rejection = Extract<AppendResult, { status: 'rejected' }>;

type Located = Rejection & { step?: number; subject?: Subject };

class BatchRejected extends Error {
  readonly result: Located;

  constructor(result: Located) {
    super('batch rejected');
    this.result = result;
  }
}

const batchKeys = ['idempotencyKey', 'writes'];
const maxWrites = 100;
const maxStepsKey = 120;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function prefixed(result: Rejection, index: number): Rejection {
  if (result.reason === 'invalid') return { ...result, field: result.field.startsWith('writes[') ? result.field : `writes[${String(index)}].${result.field}` };
  return result;
}

function batchFingerprint(writes: readonly Write[]): string {
  const canonical = canonicalJson({
    writes: writes.map((write) => ({
      subject: write.subject,
      version: write.version,
      events: write.events.map((event) => ({ type: event.type, data: event.data, voids: event.voids ?? null })),
    })),
  });
  return createHash('sha256').update(canonical).digest('hex');
}

function versionsOf(events: readonly StoredEvent[]): SubjectVersion[] {
  const versions: SubjectVersion[] = [];
  for (const event of events) {
    const found = versions.find((entry) => entry.subject.kind === event.subject.kind && entry.subject.id === event.subject.id);
    if (found) found.version = event.sequence;
    else versions.push({ subject: event.subject, version: event.sequence });
  }
  return versions;
}

const staleLimit = 50;
const voidType = 'event_voided';
const logTextLimit = 128;

const selectColumns =
  'e.sequence, e.subject_kind, e.subject_id, e.event_type, e.data, e.stored_at, e.voids, v.sequence AS voided_by';
const fromEvents = 'FROM event e LEFT JOIN event v ON v.voids = e.sequence';

export const subjectVersionSql = 'SELECT COALESCE(MAX(sequence), 0) AS version FROM event WHERE subject_kind = ? AND subject_id = ?';

function detailOf(result: Rejection): string | null {
  switch (result.reason) {
    case 'invalid':
      return `${result.field}: ${result.rule}`;
    case 'void_not_allowed':
      return result.case;
    default:
      return null;
  }
}

function describeInput(input: unknown): Pick<RejectionEntry, 'subject' | 'eventTypes' | 'idempotencyKey'> {
  const record = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  const subject = record.subject as Record<string, unknown> | null | undefined;
  const events = Array.isArray(record.events) ? (record.events as unknown[]) : [];
  const id = subject?.id === undefined ? '' : subject.id;
  return {
    subject:
      typeof subject?.kind === 'string' && typeof id === 'string'
        ? { kind: subject.kind.slice(0, logTextLimit), id: id.slice(0, logTextLimit) }
        : null,
    eventTypes: events
      .map((event) => (event as Record<string, unknown> | null)?.type)
      .filter((type): type is string => typeof type === 'string')
      .map((type) => type.slice(0, logTextLimit)),
    idempotencyKey:
      typeof record.idempotencyKey === 'string' ? record.idempotencyKey.slice(0, logTextLimit) : null,
  };
}

function toStored(row: EventRow): StoredEvent {
  return {
    sequence: row.sequence,
    subject: { kind: row.subject_kind, id: row.subject_id },
    type: row.event_type,
    data: JSON.parse(row.data) as Record<string, unknown>,
    storedAt: row.stored_at,
    voids: row.voids,
    voidedBy: row.voided_by,
  };
}

export function createEventStore(options: {
  db: Database.Database;
  registry: readonly EventType[];
  logRejection: (entry: RejectionEntry) => void;
  domain?: Domain;
  now?: () => Date;
}): EventStore {
  const { db, registry, logRejection, domain } = options;
  assertRegistry(registry);
  const now = options.now ?? (() => new Date());

  const currentVersion = db.prepare<[string, string], { version: number }>(subjectVersionSql);
  const selectRecent = db.prepare<[string, string, number], EventRow>(
    `SELECT ${selectColumns} ${fromEvents} WHERE e.subject_kind = ? AND e.subject_id = ? AND e.sequence > ? ORDER BY e.sequence DESC LIMIT 51`,
  );
  const selectByKey = db.prepare<[string], EventRow & { write_fingerprint: string }>(
    `SELECT ${selectColumns}, e.write_fingerprint ${fromEvents} WHERE e.idempotency_key = ? ORDER BY e.sequence`,
  );
  const insert = db.prepare<[number, string, string, string, string, string, string, string, number | null]>(
    'INSERT INTO event (sequence, subject_kind, subject_id, event_type, data, stored_at, idempotency_key, write_fingerprint, voids) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  );
  const maxSequence = db.prepare<[], { max: number }>('SELECT COALESCE(MAX(sequence), 0) AS max FROM event');
  const selectBySequence = db.prepare<[number], EventRow>(`SELECT ${selectColumns} ${fromEvents} WHERE e.sequence = ?`);
  const selectSubject = db.prepare<[string, string, number], EventRow>(
    `SELECT ${selectColumns} ${fromEvents} WHERE e.subject_kind = ? AND e.subject_id = ? AND e.sequence > ? ORDER BY e.sequence`,
  );

  function reject<R extends Rejection>(input: unknown, result: R): R {
    try {
      logRejection({
        time: now().toISOString(),
        reason: result.reason,
        detail: detailOf(result),
        ...describeInput(input),
      });
    } catch {
      // a log that cannot be written must not hide the rejection (R10)
    }
    return result;
  }

  function newId(kind: SubjectKind, sequence: number): string | undefined {
    const prefix = domain?.idPrefix(kind);
    return prefix === undefined ? undefined : `${prefix}_${String(sequence)}`;
  }

  function staleResult(subject: Subject, cited: number, current: number): Extract<Rejection, { reason: 'stale' }> {
    const recent = selectRecent.all(subject.kind, subject.id, cited);
    const events = recent.slice(0, staleLimit).reverse().map(toStored);
    return { status: 'rejected', reason: 'stale', version: current, events, more: recent.length > staleLimit };
  }

  function checkBefore({ check, cited }: BeforeSteps): Located | undefined {
    const problem = check?.();
    if (problem || !cited) return problem;
    const current = currentVersion.get(cited.subject.kind, cited.subject.id)?.version ?? 0;
    return current === cited.version ? undefined : { ...staleResult(cited.subject, cited.version, current), subject: cited.subject };
  }

  function applyOne(sent: Write, fingerprint: string): AppendResult {
    const subjectProblem = domain?.checkSubject(sent, db);
    if (subjectProblem) return subjectProblem;
    const firstSequence = (maxSequence.get()?.max ?? 0) + 1;
    const id = sent.subject.id ?? newId(sent.subject.kind, firstSequence);
    if (id === undefined) return { status: 'rejected', reason: 'invalid', field: 'subject.id', rule: 'missing' };
    const subject: Subject = { kind: sent.subject.kind, id };
    const write = { ...sent, subject };
    const current = currentVersion.get(write.subject.kind, write.subject.id)?.version ?? 0;
    if (current !== write.version) return staleResult(write.subject, write.version, current);
    const voided = new Set<number>();
    for (const event of write.events) {
      if (event.voids === undefined) continue;
      const target = selectBySequence.get(event.voids);
      let blocked: VoidCase | undefined;
      if (!target) blocked = 'not_found';
      else if (target.subject_kind !== write.subject.kind || target.subject_id !== write.subject.id) {
        blocked = 'other_subject';
      } else if (target.event_type === voidType) blocked = 'is_void';
      else if (target.voided_by !== null || voided.has(event.voids)) blocked = 'already_voided';
      if (blocked) {
        return { status: 'rejected', reason: 'void_not_allowed', voids: event.voids, case: blocked };
      }
      voided.add(event.voids);
    }
    const instant = now();
    let events: NewEvent[] = write.events;
    if (domain) {
      const applied = domain.apply(write, db, firstSequence, instant);
      if (!('ok' in applied)) return applied;
      events = applied.events;
    }
    const storedAt = instant.toISOString();
    const sequences: number[] = [];
    for (const [index, event] of events.entries()) {
      const sequence = firstSequence + index;
      insert.run(
        sequence,
        write.subject.kind,
        write.subject.id,
        event.type,
        JSON.stringify(event.data),
        storedAt,
        write.idempotencyKey,
        fingerprint,
        event.voids ?? null,
      );
      sequences.push(sequence);
    }
    const stored = sequences.map((sequence) => {
      const row = selectBySequence.get(sequence);
      if (!row) throw new Error(`event ${String(sequence)} was not stored`);
      return toStored(row);
    });
    domain?.project(stored, db);
    return { status: 'accepted', events: stored, version: sequences[sequences.length - 1] ?? 0 };
  }

  function earlierResult(key: string, fingerprint: string): StoredEvent[] | 'conflict' | undefined {
    const earlier = selectByKey.all(key);
    if (earlier.length === 0) return undefined;
    return earlier.every((row) => row.write_fingerprint === fingerprint) ? earlier.map(toStored) : 'conflict';
  }

  const creationKind = domain ? (type: string) => domain.creationKind(type) : undefined;
  const isRetired = (type: string): boolean => domain?.isRetired?.(type) === true;

  function check(input: unknown): { ok: true; write: Write } | Rejection {
    const checked = validateWrite(input, registry, creationKind, isRetired);
    return checked.ok ? checked : { status: 'rejected', reason: 'invalid', field: checked.field, rule: checked.rule };
  }

  function appendChecked(sent: Write): AppendResult {
    const fingerprint = writeFingerprint(sent);
    const earlier = earlierResult(sent.idempotencyKey, fingerprint);
    if (earlier === 'conflict') return { status: 'rejected', reason: 'key_conflict' };
    if (earlier) return { status: 'accepted', events: earlier, version: earlier[earlier.length - 1]?.sequence ?? 0 };
    return applyOne(sent, fingerprint);
  }

  function append(input: unknown): AppendResult {
    const checked = check(input);
    if (!('ok' in checked)) return reject(input, checked);
    const result = db.transaction(() => appendChecked(checked.write)).immediate();
    return result.status === 'rejected' ? reject(input, result) : result;
  }

  function appendSteps(idempotencyKey: string, steps: readonly Step[], before: BeforeSteps = {}): StepsResult {
    if (idempotencyKey.length > maxStepsKey) {
      return reject({ idempotencyKey }, { status: 'rejected', reason: 'invalid', field: 'idempotencyKey', rule: 'wrong_kind' });
    }
    let lastInput: unknown = { idempotencyKey };
    const run = db.transaction((): StepsResult => {
      // Once the key is stored, what the first call wrote would block its own retry.
      if (selectByKey.all(`${idempotencyKey}/0`).length === 0) {
        const problem = checkBefore(before);
        if (problem) {
          lastInput = { idempotencyKey, ...(before.cited ? { subject: before.cited.subject } : {}) };
          throw new BatchRejected(problem);
        }
      }
      const accepted: Accepted[] = [];
      for (const [index, step] of steps.entries()) {
        const built = step(accepted);
        lastInput = { ...(isRecord(built) ? built : {}), idempotencyKey: `${idempotencyKey}/${String(index)}` };
        const checked = check(lastInput);
        const result = 'ok' in checked ? appendChecked(checked.write) : checked;
        if (result.status === 'accepted') {
          accepted.push({ events: result.events, version: result.version });
          continue;
        }
        const subject = 'ok' in checked && checked.write.subject.id !== undefined ? (checked.write.subject as Subject) : undefined;
        throw new BatchRejected({ ...result, step: index, ...(result.reason === 'stale' && subject ? { subject } : {}) });
      }
      return { status: 'accepted', steps: accepted };
    });
    try {
      return run.immediate();
    } catch (error) {
      if (error instanceof BatchRejected) return reject(lastInput, error.result);
      throw error;
    }
  }

  function checkBatch(input: unknown): { ok: true; key: string; writes: Write[] } | Rejection {
    const fail = (field: string, rule: string): Rejection => ({ status: 'rejected', reason: 'invalid', field, rule });
    if (!isRecord(input)) return fail('batch', 'not_object');
    const unknown = Object.keys(input).find((key) => !batchKeys.includes(key));
    if (unknown !== undefined) return fail(unknown, 'not_defined');
    const key = input.idempotencyKey;
    const raw = input.writes;
    if (!Array.isArray(raw) || raw.length < 1 || raw.length > maxWrites) return fail('writes', Array.isArray(raw) ? 'wrong_count' : 'wrong_kind');
    const writes: Write[] = [];
    for (const [index, entry] of raw.entries()) {
      const at = `writes[${String(index)}]`;
      if (!isRecord(entry)) return fail(at, 'not_object');
      const named = Object.keys(entry).find((name) => !['subject', 'version', 'events'].includes(name));
      if (named !== undefined) return fail(`${at}.${named}`, 'not_defined');
      if (isRecord(entry.subject) && entry.subject.id === undefined) return fail(`${at}.subject.id`, 'missing');
      const checked = validateWrite({ ...entry, idempotencyKey: key }, registry, creationKind, isRetired);
      if (!checked.ok) return fail(checked.field === 'idempotencyKey' ? 'idempotencyKey' : `${at}.${checked.field}`, checked.rule);
      const { subject } = checked.write;
      if (writes.some((other) => other.subject.kind === subject.kind && other.subject.id === subject.id)) return fail(`${at}.subject`, 'named_twice');
      writes.push(checked.write);
    }
    return { ok: true, key: key as string, writes };
  }

  function appendBatch(input: unknown): BatchResult {
    const checked = checkBatch(input);
    if (!('ok' in checked)) return reject(input, checked);
    const run = db.transaction((): BatchResult => {
      const fingerprint = batchFingerprint(checked.writes);
      const earlier = earlierResult(checked.key, fingerprint);
      if (earlier === 'conflict') return { status: 'rejected', reason: 'key_conflict' };
      if (earlier) return { status: 'accepted', events: earlier, versions: versionsOf(earlier) };
      const events: StoredEvent[] = [];
      for (const [index, write] of checked.writes.entries()) {
        const result = applyOne(write, fingerprint);
        if (result.status === 'accepted') {
          events.push(...result.events);
          continue;
        }
        const located = result.reason === 'stale' ? { ...result, index, subject: write.subject as Subject } : prefixed(result, index);
        throw new BatchRejected(located);
      }
      return { status: 'accepted', events, versions: versionsOf(events) };
    });
    try {
      return run.immediate();
    } catch (error) {
      if (error instanceof BatchRejected) return reject(input, error.result);
      throw error;
    }
  }

  function read(subject: Subject, options?: { after?: number }): ReadResult {
    if (!isSubjectKind(subject.kind)) throw new TypeError('subject.kind is not a subject kind');
    if (!checkSubjectId(subject.id)) throw new TypeError('subject.id is not a valid subject id');
    const after = options?.after ?? 0;
    if (!Number.isSafeInteger(after) || after < 0) throw new TypeError('after must be an integer of 0 or more');
    const events = selectSubject.all(subject.kind, subject.id, after).map(toStored);
    return { events, version: currentVersion.get(subject.kind, subject.id)?.version ?? 0 };
  }

  return { append, appendBatch, appendSteps, read };
}
