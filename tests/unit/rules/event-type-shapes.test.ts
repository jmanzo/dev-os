import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import type { EventType } from '../../../src/core/events/event-type.ts';
import { compareWithRecord } from '../../../src/core/events/shipped-record.ts';
import type { ShippedRecord } from '../../../src/core/events/shipped-record.ts';
import { shippedEventTypes } from '../../../src/core/events/shipped-event-types.ts';

const recordPath = fileURLToPath(new URL('../../../src/core/events/shipped-event-types.json', import.meta.url));

const kinds = ['engagement', 'organization', 'contact'] as const;
const voided = (change: Partial<EventType> = {}): EventType => ({
  name: 'event_voided',
  subjectKinds: kinds,
  fields: { reason: { kind: 'text', optional: false } },
  ...change,
});
const record = (): ShippedRecord => ({
  event_voided: { subjectKinds: ['contact', 'engagement', 'organization'], fields: { reason: { kind: 'text', optional: false } } },
});

describe('shipped shapes only grow (FR-017a)', () => {
  test('the same registry and record report nothing', () => {
    expect(compareWithRecord([voided()], record())).toEqual([]);
  });

  test('a recorded field made optional is reported', () => {
    const changed = voided({ fields: { reason: { kind: 'text', optional: true } } });
    expect(compareWithRecord([changed], record())).toEqual([expect.stringContaining('event_voided.reason')]);
  });

  test('a recorded field whose kind changed or that is gone is reported', () => {
    const retyped = voided({ fields: { reason: { kind: 'integer', optional: false } } });
    expect(compareWithRecord([retyped], record())).toEqual([expect.stringContaining('event_voided.reason')]);
    expect(compareWithRecord([voided({ fields: {} })], record())).toEqual([
      expect.stringContaining('event_voided.reason'),
    ]);
  });

  test('a new required field is reported', () => {
    const grown = voided({
      fields: { reason: { kind: 'text', optional: false }, note: { kind: 'text', optional: false } },
    });
    expect(compareWithRecord([grown], record())).toEqual([expect.stringContaining('event_voided.note')]);
  });

  test('a new optional field that is not yet recorded is reported as unrecorded', () => {
    const grown = voided({
      fields: { reason: { kind: 'text', optional: false }, note: { kind: 'text', optional: true } },
    });
    expect(compareWithRecord([grown], record())).toEqual([expect.stringMatching(/event_voided\.note.*unrecorded/)]);
  });

  test('a recorded type that is no longer registered is reported', () => {
    expect(compareWithRecord([], record())).toEqual([expect.stringContaining('event_voided')]);
  });

  test('a registered type that is not recorded is reported', () => {
    expect(compareWithRecord([voided(), { name: 'event_other', subjectKinds: ['contact'], fields: {} }], record())).toEqual([
      expect.stringMatching(/event_other.*unrecorded/),
    ]);
  });

  test('a recorded subject kind that is no longer allowed is reported', () => {
    expect(compareWithRecord([voided({ subjectKinds: ['engagement'] })], record())).toEqual([
      expect.stringContaining('event_voided'),
    ]);
  });

  test('the real registry matches the real record', () => {
    const real = JSON.parse(readFileSync(recordPath, 'utf8')) as ShippedRecord;
    expect(compareWithRecord(shippedEventTypes, real)).toEqual([]);
  });
});
