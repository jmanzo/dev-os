import { describe, expect, test } from 'vitest';
import type { EventType } from '../../../src/core/events/event-type.ts';
import type { ShippedRecord } from '../../../src/core/events/shipped-record.ts';
import { recordEventTypes } from '../../../tooling/record-event-types.ts';

const voided = (change: Partial<EventType> = {}): EventType => ({
  name: 'event_voided',
  subjectKinds: ['engagement', 'contact'],
  fields: { reason: { kind: 'text', optional: false } },
  ...change,
});
const record = (): ShippedRecord => ({
  event_voided: { subjectKinds: ['contact', 'engagement'], fields: { reason: { kind: 'text', optional: false } } },
});

describe('recordEventTypes adds only what is allowed', () => {
  test('adds an unrecorded type whole', () => {
    const result = recordEventTypes([voided(), { name: 'event_other', subjectKinds: ['organization', 'contact'], fields: { a: { kind: 'integer', optional: false } } }], record());
    expect(result.errors).toEqual([]);
    expect(result.record.event_other).toEqual({
      subjectKinds: ['contact', 'organization'],
      fields: { a: { kind: 'integer', optional: false } },
    });
  });

  test('adds a new optional field and a new subject kind', () => {
    const grown = voided({
      subjectKinds: ['engagement', 'contact', 'organization'],
      fields: { reason: { kind: 'text', optional: false }, note: { kind: 'text', optional: true } },
    });
    const result = recordEventTypes([grown], record());
    expect(result.errors).toEqual([]);
    expect(result.record.event_voided?.subjectKinds).toEqual(['contact', 'engagement', 'organization']);
    expect(Object.keys(result.record.event_voided?.fields ?? {})).toEqual(['note', 'reason']);
  });

  test('refuses a new required field, a removed field, a changed kind and a removed type, leaving the record alone', () => {
    const refused: [EventType[], string][] = [
      [[voided({ fields: { reason: { kind: 'text', optional: false }, note: { kind: 'text', optional: false } } })], 'event_voided.note'],
      [[voided({ fields: {} })], 'event_voided.reason'],
      [[voided({ fields: { reason: { kind: 'integer', optional: false } } })], 'event_voided.reason'],
      [[], 'event_voided'],
    ];
    for (const [registry, name] of refused) {
      const result = recordEventTypes(registry, record());
      expect(result.errors, name).toEqual([expect.stringContaining(name)]);
      expect(result.record).toEqual(record());
    }
  });
});
