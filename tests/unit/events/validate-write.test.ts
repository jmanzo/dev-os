import { describe, expect, test } from 'vitest';
import type { EventType } from '../../../src/core/events/event-type.ts';
import { validateWrite } from '../../../src/core/events/validate-write.ts';

const registry: EventType[] = [
  {
    name: 'test_noted',
    subjectKinds: ['engagement', 'contact'],
    fields: { note: { kind: 'text', optional: false }, count: { kind: 'integer', optional: true } },
  },
  { name: 'test_flagged', subjectKinds: ['engagement'], fields: { flag: { kind: 'boolean', optional: false } } },
  {
    name: 'event_voided',
    subjectKinds: ['engagement', 'organization', 'contact'],
    fields: { reason: { kind: 'text', optional: false } },
  },
];

function valid(): Record<string, unknown> {
  return {
    subject: { kind: 'engagement', id: 'eng-001' },
    version: 0,
    idempotencyKey: 'k-1',
    events: [{ type: 'test_noted', data: { note: 'hola' } }],
  };
}

function with_(change: (write: Record<string, unknown>) => void): unknown {
  const write = valid();
  change(write);
  return write;
}

function events(write: Record<string, unknown>): Record<string, unknown>[] {
  return write.events as Record<string, unknown>[];
}

function firstEvent(write: Record<string, unknown>): Record<string, unknown> {
  return events(write)[0] ?? {};
}

function rejected(input: unknown): { field: string; rule: string } {
  const result = validateWrite(input, registry);
  if (result.ok) throw new Error('expected a rejection');
  return { field: result.field, rule: result.rule };
}

describe('validateWrite', () => {
  test('a valid write returns the parsed write', () => {
    const result = validateWrite(valid(), registry);
    expect(result).toEqual({ ok: true, write: valid() });
  });

  test('a write that is not an object is invalid', () => {
    for (const input of [null, 'x', 3, []]) {
      expect(rejected(input).field).toBe('write');
    }
  });

  test('unknown top-level or event-level keys', () => {
    expect(rejected(with_((w) => (w.sequence = 7))).field).toBe('sequence');
    expect(rejected(with_((w) => (firstEvent(w).storedAt = 'x'))).field).toBe('events[0].storedAt');
  });

  test('subject kind and id', () => {
    expect(rejected(with_((w) => (w.subject = { kind: 'deal', id: 'x' }))).field).toBe('subject.kind');
    expect(rejected(with_((w) => (w.subject = { kind: 'engagement', id: 'a b' }))).field).toBe('subject.id');
    expect(rejected(with_((w) => delete w.subject)).field).toBe('subject');
  });

  test('version', () => {
    expect(rejected(with_((w) => delete w.version)).field).toBe('version');
    for (const version of [-1, 1.5, '3']) {
      expect(rejected(with_((w) => (w.version = version))).field).toBe('version');
    }
  });

  test('idempotency key', () => {
    expect(rejected(with_((w) => delete w.idempotencyKey)).field).toBe('idempotencyKey');
    for (const key of ['', 'x'.repeat(129), 'has space']) {
      expect(rejected(with_((w) => (w.idempotencyKey = key))).field).toBe('idempotencyKey');
    }
    expect(validateWrite(with_((w) => (w.idempotencyKey = 'x'.repeat(128))), registry).ok).toBe(true);
  });

  test('number of events', () => {
    expect(rejected(with_((w) => (w.events = []))).field).toBe('events');
    const one = { type: 'test_noted', data: { note: 'x' } };
    expect(rejected(with_((w) => (w.events = Array.from({ length: 101 }, () => one)))).field).toBe('events');
    expect(validateWrite(with_((w) => (w.events = Array.from({ length: 100 }, () => one))), registry).ok).toBe(
      true,
    );
  });

  test('event type must be registered and allowed for the subject kind', () => {
    const unknown = rejected(with_((w) => (firstEvent(w).type = 'test_unknown')));
    expect(unknown.field).toBe('events[0].type');
    expect(unknown.rule).toContain('test_unknown');
    const wrongKind = rejected(
      with_((w) => {
        w.subject = { kind: 'contact', id: 'con-001' };
        events(w)[0] = { type: 'test_flagged', data: { flag: true } };
      }),
    );
    expect(wrongKind.field).toBe('events[0].type');
    expect(wrongKind.rule).toContain('contact');
  });

  test('data is checked with validateData', () => {
    expect(rejected(with_((w) => (firstEvent(w).data = { note: 5 })))).toEqual({
      field: 'events[0].data.note',
      rule: 'wrong_kind',
    });
  });

  test('voids is present exactly on event_voided, as a positive integer', () => {
    expect(rejected(with_((w) => (firstEvent(w).voids = 3))).field).toBe('events[0].voids');
    const voided = (voids: unknown): unknown =>
      with_((w) => {
        events(w)[0] = { type: 'event_voided', data: { reason: 'x' }, ...(voids === undefined ? {} : { voids }) };
      });
    expect(rejected(voided(undefined)).field).toBe('events[0].voids');
    expect(rejected(voided(0)).field).toBe('events[0].voids');
    expect(rejected(voided(1.5)).field).toBe('events[0].voids');
    expect(validateWrite(voided(4), registry).ok).toBe(true);
  });

  test('reports the position of an invalid later event', () => {
    const good = { type: 'test_noted', data: { note: 'x' } };
    const result = rejected(with_((w) => (w.events = [good, good, { type: 'test_noted', data: {} }])));
    expect(result.field).toBe('events[2].data.note');
  });

  test('rule text never carries a value from the data', () => {
    const result = rejected(with_((w) => (firstEvent(w).data = { note: 'x', 'ZZ-NAME': 'ZZ-SECRET-7f3a' })));
    expect(JSON.stringify(result)).not.toContain('ZZ-SECRET-7f3a');
  });
});
