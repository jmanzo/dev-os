import { describe, expect, test } from 'vitest';
import { canonicalJson, writeFingerprint } from '../../../src/core/events/canonical.ts';

const first: { type: string; data: Record<string, unknown>; voids?: number } = {
  type: 'test_noted',
  data: { note: 'a', count: 1 },
};
const second: { type: string; data: Record<string, unknown>; voids?: number } = {
  type: 'test_noted',
  data: { note: 'b' },
};
const base = { subject: { kind: 'engagement' as const, id: 'eng-001' }, version: 0, events: [first, second] };

describe('canonicalJson', () => {
  test('sorts object keys recursively', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe(canonicalJson({ a: { c: 3, d: 2 }, b: 1 }));
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
  });

  test('keeps array order', () => {
    expect(canonicalJson([2, 1])).toBe('[2,1]');
    expect(canonicalJson([2, 1])).not.toBe(canonicalJson([1, 2]));
  });
});

describe('writeFingerprint', () => {
  test('is 64 lowercase hex characters', () => {
    expect(writeFingerprint(base)).toMatch(/^[0-9a-f]{64}$/);
  });

  test('is equal when only the key order inside data differs', () => {
    const reordered = {
      ...base,
      events: [{ type: 'test_noted', data: { count: 1, note: 'a' } }, second],
    };
    expect(writeFingerprint(reordered)).toBe(writeFingerprint(base));
  });

  test('differs when anything that is stored differs', () => {
    const fingerprint = writeFingerprint(base);
    const variants = [
      { ...base, subject: { kind: 'contact' as const, id: 'eng-001' } },
      { ...base, subject: { kind: 'engagement' as const, id: 'eng-002' } },
      { ...base, version: 1 },
      { ...base, events: [{ ...first, type: 'test_flagged' }, second] },
      { ...base, events: [{ ...first, data: { note: 'z' } }, second] },
      { ...base, events: [{ ...first, voids: 4 }, second] },
      { ...base, events: [second, first] },
    ];
    for (const variant of variants) {
      expect(writeFingerprint(variant)).not.toBe(fingerprint);
    }
  });

  test('ignores the idempotency key', () => {
    expect(writeFingerprint({ ...base, idempotencyKey: 'k-1' } as typeof base)).toBe(
      writeFingerprint({ ...base, idempotencyKey: 'k-2' } as typeof base),
    );
  });
});
