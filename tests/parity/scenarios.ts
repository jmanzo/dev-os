import type { OperationResult } from '../../src/server/operations.ts';
import { dailyScenarios } from './daily-scenarios.ts';
import { moneyScenarios } from './money-scenarios.ts';
import type { Results, Scenario } from './scenario.ts';

const engagement = (id: string) => ({ kind: 'engagement', id });

function noted(note: string) {
  return { type: 'test_noted', data: { note } };
}

function write(id: string, version: number | ((results: Results) => number), key: string, events: unknown[]) {
  return (results: Results) => ({
    subject: engagement(id),
    version: typeof version === 'function' ? version(results) : version,
    idempotencyKey: key,
    events,
  });
}

function versionOf(results: Results, name: string): number {
  const result = results[name] as Extract<OperationResult, { version: number }>;
  return result.version;
}

function eventsOf(results: Results, name: string) {
  return (results[name] as Extract<OperationResult, { events: unknown[] }>).events;
}

function read(id: string, after?: number) {
  return { subject: engagement(id), ...(after === undefined ? {} : { after }) };
}

const invalidWrite = (field: string, rule: string) => ({ status: 'rejected', reason: 'invalid', field, rule });
const invalidRead = (field: string) => ({ status: 'rejected', reason: 'invalid', field, rule: 'wrong_kind' });
const nothingStored = (id: string) => ({ call: 'read_events', input: read(id), expect: { status: 'ok', events: [], version: 0 } });

const baseScenarios: Scenario[] = [
  {
    name: 'an accepted write returns the stored event and the new version',
    steps: [
      {
        call: 'append_events',
        input: write('eng-001', 0, 'k-s1-1', [noted('hello')]),
        expect: {
          status: 'accepted',
          version: 1,
          events: [
            {
              sequence: 1,
              subject: engagement('eng-001'),
              type: 'test_noted',
              data: { note: 'hello' },
              voids: null,
              voidedBy: null,
            },
          ],
        },
      },
    ],
  },
  {
    name: 'a stale write returns the current version and the events since',
    steps: [
      { call: 'append_events', input: write('eng-001', 0, 'k-s2-1', [noted('one')]), expect: { status: 'accepted' }, as: 'first' },
      {
        call: 'append_events',
        input: write('eng-001', (r) => versionOf(r, 'first'), 'k-s2-2', [noted('two')]),
        expect: { status: 'accepted' },
        as: 'second',
      },
      {
        call: 'append_events',
        input: write('eng-001', (r) => versionOf(r, 'first'), 'k-s2-3', [noted('three')]),
        expect: (r) => ({
          status: 'rejected',
          reason: 'stale',
          version: versionOf(r, 'second'),
          events: eventsOf(r, 'second'),
          more: false,
        }),
      },
    ],
  },
  {
    name: 'a stale write with more than 50 events since returns the last 50 and more',
    steps: [
      {
        call: 'append_events',
        input: write('eng-001', 0, 'k-s3-1', Array.from({ length: 60 }, (_, index) => noted(`n-${String(index)}`))),
        expect: { status: 'accepted', version: 60 },
        as: 'big',
      },
      {
        call: 'append_events',
        input: write('eng-001', 0, 'k-s3-2', [noted('late')]),
        expect: (r) => ({
          status: 'rejected',
          reason: 'stale',
          version: 60,
          events: eventsOf(r, 'big').slice(10),
          more: true,
        }),
      },
    ],
  },
  {
    name: 'an identical retry returns the original result and stores nothing',
    steps: [
      { call: 'append_events', input: write('eng-001', 0, 'k-s4-1', [noted('once')]), expect: { status: 'accepted' }, as: 'first' },
      { call: 'append_events', input: write('eng-001', 0, 'k-s4-1', [noted('once')]), expect: (r) => ({ ...r.first }) },
      {
        call: 'read_events',
        input: read('eng-001'),
        expect: (r) => ({ status: 'ok', version: 1, events: eventsOf(r, 'first') }),
      },
      {
        call: 'append_events',
        input: write('eng-001', (r) => versionOf(r, 'first'), 'k-s4-2', [noted('twice')]),
        expect: { status: 'accepted' },
      },
      { call: 'append_events', input: write('eng-001', 0, 'k-s4-1', [noted('once')]), expect: (r) => ({ ...r.first }) },
    ],
  },
  {
    name: 'a reused key with different content is a key conflict and stores nothing',
    steps: [
      { call: 'append_events', input: write('eng-001', 0, 'k-s5-1', [noted('a')]), expect: { status: 'accepted' }, as: 'first' },
      {
        call: 'append_events',
        input: write('eng-001', (r) => versionOf(r, 'first'), 'k-s5-1', [noted('b')]),
        expect: { status: 'rejected', reason: 'key_conflict' },
      },
      { call: 'append_events', input: write('eng-002', 0, 'k-s5-1', [noted('a')]), expect: { status: 'rejected', reason: 'key_conflict' } },
      nothingStored('eng-002'),
      { call: 'read_events', input: read('eng-001'), expect: (r) => ({ status: 'ok', events: eventsOf(r, 'first') }) },
    ],
  },
  {
    name: 'an invalid write names the field and the rule and stores nothing',
    steps: [
      { call: 'append_events', input: write('eng-001', 0, 'k-s6-1', [{ type: 'nope', data: {} }]), expect: invalidWrite('events[0].type', 'not_registered: nope') },
      { call: 'append_events', input: write('eng-001', 0, 'k-s6-2', [{ type: 'test_noted', data: {} }]), expect: { status: 'rejected', reason: 'invalid', field: 'events[0].data.note' } },
      {
        call: 'append_events',
        input: { subject: { kind: 'widget', id: 'eng-001' }, version: 0, idempotencyKey: 'k-s6-3', events: [noted('x')] },
        expect: invalidWrite('subject.kind', 'wrong_kind'),
      },
      {
        call: 'append_events',
        input: { subject: engagement('eng-001'), version: 0, idempotencyKey: 'k-s6-4', events: [noted('x')], extra: 1 },
        expect: invalidWrite('extra', 'not_defined'),
      },
      {
        call: 'append_events',
        input: { subject: engagement('eng-001'), version: 0, idempotencyKey: 'k-s6-5', events: [noted('x')], sequence: 7 },
        expect: invalidWrite('sequence', 'not_defined'),
      },
      { call: 'append_events', input: write('eng-001', 0, 'k-s6-6', []), expect: invalidWrite('events', 'wrong_count') },
      {
        call: 'append_events',
        input: write('eng-001', 0, 'k-s6-7', [noted('a'), { type: 'test_noted', subject: engagement('eng-002'), data: { note: 'b' } }]),
        expect: invalidWrite('events[1].subject', 'not_defined'),
      },
      {
        call: 'append_events',
        input: { subject: engagement('eng-001'), version: 0, events: [noted('x')] },
        expect: invalidWrite('idempotencyKey', 'missing'),
      },
      nothingStored('eng-001'),
    ],
  },
  {
    name: 'a void marks the earlier event and both are read back',
    steps: [
      { call: 'append_events', input: write('eng-001', 0, 'k-s7-1', [noted('oops')]), expect: { status: 'accepted' }, as: 'first' },
      {
        call: 'append_events',
        input: (r: Results) =>
          write('eng-001', versionOf(r, 'first'), 'k-s7-2', [
            { type: 'event_voided', data: { reason: 'mistake' }, voids: versionOf(r, 'first') },
          ])(r),
        expect: { status: 'accepted', version: 2 },
      },
      {
        call: 'read_events',
        input: read('eng-001'),
        expect: {
          status: 'ok',
          version: 2,
          events: [
            { sequence: 1, voids: null, voidedBy: 2 },
            { sequence: 2, type: 'event_voided', voids: 1, voidedBy: null },
          ],
        },
      },
    ],
  },
  {
    name: 'a void that is not allowed names the case',
    steps: [
      { call: 'append_events', input: write('eng-001', 0, 'k-s8-1', [noted('target')]), expect: { status: 'accepted' }, as: 'first' },
      {
        call: 'append_events',
        input: write('eng-001', 1, 'k-s8-2', [{ type: 'event_voided', data: { reason: 'r' }, voids: 999 }]),
        expect: { status: 'rejected', reason: 'void_not_allowed', voids: 999, case: 'not_found' },
      },
      {
        call: 'append_events',
        input: write('eng-002', 0, 'k-s8-3', [{ type: 'event_voided', data: { reason: 'r' }, voids: 1 }]),
        expect: { status: 'rejected', reason: 'void_not_allowed', voids: 1, case: 'other_subject' },
      },
      {
        call: 'append_events',
        input: write('eng-001', 1, 'k-s8-4', [{ type: 'event_voided', data: { reason: 'r' }, voids: 1 }]),
        expect: { status: 'accepted', version: 2 },
      },
      {
        call: 'append_events',
        input: write('eng-001', 2, 'k-s8-5', [{ type: 'event_voided', data: { reason: 'r' }, voids: 2 }]),
        expect: { status: 'rejected', reason: 'void_not_allowed', voids: 2, case: 'is_void' },
      },
      {
        call: 'append_events',
        input: write('eng-001', 2, 'k-s8-6', [{ type: 'event_voided', data: { reason: 'again' }, voids: 1 }]),
        expect: { status: 'rejected', reason: 'void_not_allowed', voids: 1, case: 'already_voided' },
      },
    ],
  },
  {
    name: 'a read is scoped to one subject and can start after a version',
    steps: [
      { call: 'append_events', input: write('eng-001', 0, 'k-s9-1', [noted('a1'), noted('a2')]), expect: { status: 'accepted' }, as: 'a' },
      { call: 'append_events', input: write('eng-002', 0, 'k-s9-2', [noted('b1')]), expect: { status: 'accepted' }, as: 'b' },
      { call: 'read_events', input: read('eng-001'), expect: (r) => ({ status: 'ok', version: 2, events: eventsOf(r, 'a') }) },
      { call: 'read_events', input: read('eng-002'), expect: (r) => ({ status: 'ok', version: 3, events: eventsOf(r, 'b') }) },
      { call: 'read_events', input: read('eng-001', 1), expect: (r) => ({ status: 'ok', version: 2, events: eventsOf(r, 'a').slice(1) }) },
      { call: 'read_events', input: read('eng-003'), expect: { status: 'ok', events: [], version: 0 } },
    ],
  },
  {
    name: 'bad read arguments name the field',
    steps: [
      { call: 'read_events', input: { subject: { kind: 'widget', id: 'eng-001' } }, expect: invalidRead('subject.kind') },
      { call: 'read_events', input: { subject: { kind: 'engagement', id: '' } }, expect: invalidRead('subject.id') },
      { call: 'read_events', input: { subject: engagement('eng-001'), after: -1 }, expect: invalidRead('after') },
      { call: 'read_events', input: { subject: engagement('eng-001'), after: 1.5 }, expect: invalidRead('after') },
      { call: 'read_events', input: { subject: engagement('eng-001'), after: 'x' }, expect: invalidRead('after') },
    ],
  },
  {
    name: 'Spanish text and emoji come back byte for byte',
    steps: [
      { call: 'append_events', input: write('eng-001', 0, 'k-s11-1', [noted('Reunión con señora Peña 🎉')]), expect: { status: 'accepted' } },
      {
        call: 'read_events',
        input: read('eng-001'),
        expect: { status: 'ok', events: [{ data: { note: 'Reunión con señora Peña 🎉' } }] },
      },
    ],
  },
  {
    name: 'a subject with no events reads empty, and a write of 101 events is invalid',
    steps: [
      { call: 'read_events', input: read('eng-001'), expect: { status: 'ok', events: [], version: 0 } },
      {
        call: 'append_events',
        input: write('eng-001', 0, 'k-s12-1', Array.from({ length: 101 }, (_, index) => noted(`n-${String(index)}`))),
        expect: invalidWrite('events', 'wrong_count'),
      },
      nothingStored('eng-001'),
    ],
  },
  {
    name: 'input that has no subject is invalid on both operations',
    steps: [
      { call: 'read_events', input: {}, expect: { status: 'rejected', reason: 'invalid', field: 'subject', rule: 'not_object' } },
      { call: 'read_events', input: { subject: 'eng-001' }, expect: { status: 'rejected', reason: 'invalid', field: 'subject', rule: 'not_object' } },
      { call: 'append_events', input: {}, expect: { status: 'rejected', reason: 'invalid', field: 'subject', rule: 'not_object' } },
      nothingStored('eng-001'),
    ],
  },
];

export const scenarios: Scenario[] = [...baseScenarios, ...dailyScenarios, ...moneyScenarios];
