import { validateData } from './event-type.ts';
import type { EventType } from './event-type.ts';
import { checkSubjectId, isSubjectKind } from './subject.ts';
import type { SubjectKind } from './subject.ts';

export type NewEvent = { type: string; data: Record<string, unknown>; voids?: number };
export type WriteSubject = { kind: SubjectKind; id?: string };
export type Write = {
  subject: WriteSubject;
  version: number;
  idempotencyKey: string;
  events: NewEvent[];
};
export type WriteCheck = { ok: true; write: Write } | { ok: false; field: string; rule: string };

const writeKeys = ['subject', 'version', 'idempotencyKey', 'events'];
const eventKeys = ['type', 'data', 'voids'];
const keyPattern = /^[\x21-\x7E]{1,128}$/;
const maxEvents = 100;
const voidType = 'event_voided';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(field: string, rule: string): WriteCheck {
  return { ok: false, field, rule };
}

function checkEvent(
  raw: unknown,
  index: number,
  subjectKind: string,
  registry: readonly EventType[],
): WriteCheck | undefined {
  const at = `events[${String(index)}]`;
  if (!isRecord(raw)) return fail(at, 'not_object');
  for (const key of Object.keys(raw)) {
    if (!eventKeys.includes(key)) return fail(`${at}.${key}`, 'not_defined');
  }
  if (typeof raw.type !== 'string') return fail(`${at}.type`, 'wrong_kind');
  const type = registry.find((candidate) => candidate.name === raw.type);
  if (!type) return fail(`${at}.type`, `not_registered: ${raw.type}`);
  if (!(type.subjectKinds as readonly string[]).includes(subjectKind)) {
    return fail(`${at}.type`, `not_allowed_for_subject_kind: ${subjectKind}`);
  }
  const data = validateData(type, raw.data);
  if (!data.ok) {
    return fail(data.field === '' ? `${at}.data` : `${at}.data.${data.field}`, data.rule);
  }
  const isVoid = type.name === voidType;
  if (isVoid || Object.hasOwn(raw, 'voids')) {
    const voids = raw.voids;
    if (!isVoid) return fail(`${at}.voids`, 'not_allowed');
    if (!Number.isSafeInteger(voids) || (voids as number) < 1) {
      return fail(`${at}.voids`, Object.hasOwn(raw, 'voids') ? 'wrong_kind' : 'missing');
    }
  }
  return undefined;
}

export function validateWrite(
  input: unknown,
  registry: readonly EventType[],
  creationKind?: (type: string) => SubjectKind | undefined,
  isRetired?: (type: string) => boolean,
): WriteCheck {
  if (!isRecord(input)) return fail('write', 'not_object');
  for (const key of Object.keys(input)) {
    if (!writeKeys.includes(key)) return fail(key, 'not_defined');
  }

  const subject = input.subject;
  if (!isRecord(subject)) return fail('subject', 'not_object');
  if (!isSubjectKind(subject.kind)) return fail('subject.kind', 'wrong_kind');
  const creating = subject.id === undefined && creationKind !== undefined;
  if (!creating && !checkSubjectId(subject.id)) return fail('subject.id', 'wrong_kind');

  const version = input.version;
  if (!Number.isSafeInteger(version) || (version as number) < 0) {
    return fail('version', Object.hasOwn(input, 'version') ? 'wrong_kind' : 'missing');
  }

  const key = input.idempotencyKey;
  if (typeof key !== 'string' || !keyPattern.test(key)) {
    return fail('idempotencyKey', Object.hasOwn(input, 'idempotencyKey') ? 'wrong_kind' : 'missing');
  }

  const events = input.events;
  if (!Array.isArray(events) || events.length < 1 || events.length > maxEvents) {
    return fail('events', Array.isArray(events) ? 'wrong_count' : 'wrong_kind');
  }
  for (const [index, raw] of events.entries()) {
    const problem = checkEvent(raw, index, subject.kind, registry);
    if (!problem) continue;
    // A host must not repair the data of an event that no write takes.
    if (isRecord(raw) && typeof raw.type === 'string' && isRetired?.(raw.type) === true) return fail(`events[${String(index)}].type`, 'retired_type');
    return problem;
  }
  if (creationKind) {
    const types = (events as { type: string }[]).map((event) => event.type);
    const late = types.findIndex((type, index) => index > 0 && creationKind(type) !== undefined);
    if (late !== -1) return fail(`events[${String(late)}].type`, 'creation_not_first');
    const first = creationKind(types[0] ?? '') !== undefined;
    if (creating) {
      if (!first) return fail('subject.id', 'missing');
      if (version !== 0) return fail('version', 'must_be_zero');
    } else if (first) {
      return fail('subject.id', 'not_allowed');
    }
  }

  return {
    ok: true,
    write: {
      subject: creating ? { kind: subject.kind } : { kind: subject.kind, id: subject.id as string },
      version: version as number,
      idempotencyKey: key,
      events: events as NewEvent[],
    },
  };
}
