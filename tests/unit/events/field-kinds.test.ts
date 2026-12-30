import { describe, expect, test } from 'vitest';
import { assertRegistry, validateData } from '../../../src/core/events/event-type.ts';
import type { EventType, Field } from '../../../src/core/events/event-type.ts';
import { canonicalRecord, recordIssues } from '../../../src/core/events/shipped-record.ts';
import { appendEventsInputSchema } from '../../../src/server/input-schema.ts';

const typeWith = (fields: Record<string, Field>): EventType => ({ name: 'task_changed', subjectKinds: ['engagement'], fields });
const dated = typeWith({ dueDate: { kind: 'date', optional: true } });
const nullableText = typeWith({ waitingOn: { kind: 'text', optional: true, nullable: true } });
const nullableDate = typeWith({ dueDate: { kind: 'date', optional: true, nullable: true } });

describe('the date field kind (R5)', () => {
  test.each(['2026-11-23', '2024-02-29'])('%s is a date', (value) => {
    expect(validateData(dated, { dueDate: value })).toEqual({ ok: true });
  });

  test.each<unknown>(['2026-02-30', '2026-2-3', '2026-13-01', '2026-11-23T00:00:00.000Z', 20261123, null])('%s is wrong_kind', (value) => {
    expect(validateData(dated, { dueDate: value })).toEqual({ ok: false, field: 'dueDate', rule: 'wrong_kind' });
  });
});

describe('nullable fields (R5)', () => {
  test('null is accepted only on a nullable field', () => {
    expect(validateData(nullableText, { waitingOn: null })).toEqual({ ok: true });
    expect(validateData(nullableDate, { dueDate: null })).toEqual({ ok: true });
    expect(validateData(typeWith({ waitingOn: { kind: 'text', optional: true } }), { waitingOn: null })).toEqual({
      ok: false,
      field: 'waitingOn',
      rule: 'wrong_kind',
    });
  });

  test('the record writes nullable only when it is set', () => {
    const record = canonicalRecord([typeWith({ a: { kind: 'text', optional: true }, b: { kind: 'text', optional: true, nullable: true } })]);
    expect(record.task_changed?.fields).toEqual({ a: { kind: 'text', optional: true }, b: { kind: 'text', optional: true, nullable: true } });
    expect(JSON.stringify(record.task_changed?.fields.a)).toBe('{"kind":"text","optional":true}');
  });

  test('a recorded field whose nullable changed is breaking, either way', () => {
    const plain = canonicalRecord([typeWith({ a: { kind: 'text', optional: true } })]);
    const made = recordIssues([typeWith({ a: { kind: 'text', optional: true, nullable: true } })], plain);
    expect(made).toEqual([{ kind: 'breaking', message: expect.stringContaining('task_changed.a') as unknown }]);
    const nullable = canonicalRecord([typeWith({ a: { kind: 'text', optional: true, nullable: true } })]);
    const lost = recordIssues([typeWith({ a: { kind: 'text', optional: true } })], nullable);
    expect(lost).toEqual([{ kind: 'breaking', message: expect.stringContaining('task_changed.a') as unknown }]);
  });
});

describe('the input schema maps the new kinds (R5)', () => {
  type Branch = { properties: { data: { properties: Record<string, unknown> } } };
  const dataOf = (type: EventType) =>
    (appendEventsInputSchema([type], { subject_kind: ['engagement'] }) as { properties: { events: { items: { oneOf: Branch[] } } } }).properties.events.items
      .oneOf[0]?.properties.data.properties;

  test('date, nullable text and nullable date', () => {
    expect(dataOf(dated)).toEqual({ dueDate: { type: 'string', format: 'date' } });
    expect(dataOf(nullableText)).toEqual({ waitingOn: { type: ['string', 'null'] } });
    expect(dataOf(nullableDate)).toEqual({ dueDate: { type: ['string', 'null'], format: 'date' } });
  });
});

describe('the ranged integer field (R4)', () => {
  const ranged = typeWith({ estimate: { kind: 'integer', optional: true, min: 5, max: 480 } });
  const rangedNullable = typeWith({ estimate: { kind: 'integer', optional: true, nullable: true, min: 5, max: 480 } });

  test.each([5, 480, 60])('%s is accepted', (value) => {
    expect(validateData(ranged, { estimate: value })).toEqual({ ok: true });
  });

  test.each<unknown>([4, 481, 30.5, '30', true, Number.NaN, 2 ** 53])('%s is out_of_range: 5-480', (value) => {
    expect(validateData(ranged, { estimate: value })).toEqual({ ok: false, field: 'estimate', rule: 'out_of_range: 5-480' });
  });

  test('null is accepted before the range check on a nullable field', () => {
    expect(validateData(rangedNullable, { estimate: null })).toEqual({ ok: true });
    expect(validateData(ranged, { estimate: null })).toEqual({ ok: false, field: 'estimate', rule: 'out_of_range: 5-480' });
  });

  test('a registry with min on a text field, or only one bound, throws naming the type and field', () => {
    expect(() => {
      assertRegistry([typeWith({ title: { kind: 'text', optional: true, min: 1, max: 2 } })]);
    }).toThrow(/task_changed\.title/);
    expect(() => {
      assertRegistry([typeWith({ n: { kind: 'integer', optional: true, min: 1 } })]);
    }).toThrow(/task_changed\.n/);
    expect(() => {
      assertRegistry([typeWith({ n: { kind: 'integer', optional: true, max: 1 } })]);
    }).toThrow(/task_changed\.n/);
    expect(() => {
      assertRegistry([ranged]);
    }).not.toThrow();
  });

  test('the record writes min and max only when present, and reports a change as breaking', () => {
    const plain = canonicalRecord([typeWith({ n: { kind: 'integer', optional: true } })]);
    expect(JSON.stringify(plain.task_changed?.fields.n)).toBe('{"kind":"integer","optional":true}');
    const record = canonicalRecord([ranged]);
    expect(record.task_changed?.fields.estimate).toEqual({ kind: 'integer', optional: true, min: 5, max: 480 });
    expect(recordIssues([ranged], record)).toEqual([]);
    const changed = typeWith({ estimate: { kind: 'integer', optional: true, min: 10, max: 480 } });
    expect(recordIssues([changed], record)).toEqual([{ kind: 'breaking', message: expect.stringContaining('task_changed.estimate') as unknown }]);
    expect(recordIssues([typeWith({ estimate: { kind: 'integer', optional: true } })], record)).toHaveLength(1);
    const added = canonicalRecord([typeWith({ estimate: { kind: 'integer', optional: true } })]);
    expect(recordIssues([ranged], added)).toEqual([{ kind: 'breaking', message: expect.stringContaining('task_changed.estimate') as unknown }]);
  });

  test('the input schema maps a ranged integer to minimum and maximum', () => {
    type Branch = { properties: { data: { properties: Record<string, unknown> } } };
    const dataOf = (type: EventType) =>
      (appendEventsInputSchema([type], { subject_kind: ['engagement'] }) as { properties: { events: { items: { oneOf: Branch[] } } } }).properties.events.items
        .oneOf[0]?.properties.data.properties;
    expect(dataOf(ranged)).toEqual({ estimate: { type: 'integer', minimum: 5, maximum: 480 } });
    expect(dataOf(rangedNullable)).toEqual({ estimate: { type: ['integer', 'null'], minimum: 5, maximum: 480 } });
  });
});
