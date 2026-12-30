import { describe, expect, test } from 'vitest';
import { validateData } from '../../../src/core/events/event-type.ts';
import type { EventType } from '../../../src/core/events/event-type.ts';
import { checkSubjectId, isSubjectKind } from '../../../src/core/events/subject.ts';

const sample: EventType = {
  name: 'sample',
  subjectKinds: ['engagement'],
  fields: {
    note: { kind: 'text', optional: false },
    count: { kind: 'integer', optional: true },
    flag: { kind: 'boolean', optional: true },
    at: { kind: 'timestamp', optional: true },
  },
};

describe('isSubjectKind', () => {
  test('is true for exactly the three kinds', () => {
    for (const kind of ['engagement', 'organization', 'contact']) {
      expect(isSubjectKind(kind), kind).toBe(true);
    }
    for (const other of ['deal', 'agent', '', 'Engagement', 1, null, undefined]) {
      expect(isSubjectKind(other), String(other)).toBe(false);
    }
  });
});

describe('checkSubjectId', () => {
  test('accepts 1 to 64 characters of letters, digits, underscore and hyphen', () => {
    expect(checkSubjectId('eng-001')).toBe(true);
    expect(checkSubjectId('a')).toBe(true);
    expect(checkSubjectId('A_b-9'.repeat(12) + 'abcd')).toBe(true);
  });

  test('rejects the wrong form', () => {
    for (const id of ['', 'x'.repeat(65), 'eng 001', 'eng/001', 5, null]) {
      expect(checkSubjectId(id), String(id)).toBe(false);
    }
  });
});

describe('validateData', () => {
  test('accepts valid data', () => {
    expect(validateData(sample, { note: '' })).toEqual({ ok: true });
    expect(
      validateData(sample, { note: 'á 🎉', count: 3, flag: false, at: '2026-11-18T14:03:00.000Z' }),
    ).toEqual({ ok: true });
  });

  test('rejects data that is not an object', () => {
    for (const data of [[], null, 'x']) {
      expect(validateData(sample, data)).toMatchObject({ ok: false, rule: 'not_object' });
    }
  });

  test('rejects a missing required field', () => {
    expect(validateData(sample, {})).toEqual({ ok: false, field: 'note', rule: 'missing' });
  });

  test('rejects a field of the wrong kind', () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ note: 1 }, 'note'],
      [{ note: 'x', count: 1.5 }, 'count'],
      [{ note: 'x', count: 2 ** 53 }, 'count'],
      [{ note: 'x', count: null }, 'count'],
      [{ note: 'x', flag: 'yes' }, 'flag'],
      [{ note: 'x', at: '2026-11-18' }, 'at'],
      [{ note: 'x', at: '2026-02-30T00:00:00.000Z' }, 'at'],
    ];
    for (const [data, field] of cases) {
      expect(validateData(sample, data)).toEqual({ ok: false, field, rule: 'wrong_kind' });
    }
  });

  test('rejects a field the type does not define', () => {
    expect(validateData(sample, { note: 'x', extra: 1 })).toEqual({
      ok: false,
      field: 'extra',
      rule: 'not_defined',
    });
  });

  test('rejects data over 262,144 bytes as UTF-8 JSON', () => {
    const result = validateData(sample, { note: 'x'.repeat(262_144) });
    expect(result).toMatchObject({ ok: false, rule: 'too_large' });
    expect(validateData(sample, { note: 'x'.repeat(262_144 - 11) })).toEqual({ ok: true });
  });

  test('failures carry the field name and never the value', () => {
    const result = validateData(sample, { note: 'x', 'ZZ-NAME': 'ZZ-SECRET-7f3a' });
    expect(JSON.stringify(result)).not.toContain('ZZ-SECRET-7f3a');
    const wrong = validateData(sample, { note: 'x', count: 'ZZ-SECRET-7f3a' });
    expect(JSON.stringify(wrong)).not.toContain('ZZ-SECRET-7f3a');
  });
});
