import { describe, expect, test } from 'vitest';
import { compact, toSecond } from '../../../src/core/daily/compact.ts';

describe('compact (R8, FR-023)', () => {
  test('drops null, undefined, false, empty strings, empty arrays and empty objects, recursively', () => {
    expect(compact({ a: null, b: undefined, c: false, d: '', e: [], f: {}, g: { h: null, i: [] }, j: [{ k: null }], l: 'x' })).toEqual({ l: 'x' });
  });

  test('keeps 0, true and non-empty strings, and keeps array order', () => {
    expect(compact({ n: 0, t: true, s: 'x', list: [3, 1, 2] })).toEqual({ n: 0, t: true, s: 'x', list: [3, 1, 2] });
  });

  test('never drops a top-level key listed in keep', () => {
    expect(compact({ dayList: [], x: [] }, { keep: ['dayList'] })).toEqual({ dayList: [] });
  });

  test('never mutates its input', () => {
    const input = { a: null, b: { c: [] as unknown[], d: 1 } };
    const copy = structuredClone(input);
    compact(input);
    expect(input).toEqual(copy);
  });

  test('toSecond cuts the milliseconds', () => {
    expect(toSecond('2026-11-24T14:03:22.517Z')).toBe('2026-11-24T14:03:22Z');
  });
});
