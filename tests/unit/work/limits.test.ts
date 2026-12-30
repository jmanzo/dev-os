import { describe, expect, test } from 'vitest';
import { checkText, normalizeText } from '../../../src/core/work/limits.ts';

const letters = (count: number) => 'a'.repeat(count);
const measured = (value: string) => checkText(normalizeText(value), 280);

describe('text limits count code points after NFC and trim (R7)', () => {
  test('at the limit is accepted', () => {
    expect(measured(letters(280))).toBeUndefined();
    expect(measured('á'.repeat(280))).toBeUndefined();
    expect(measured(letters(279) + '🥐')).toBeUndefined();
    expect(measured(`  ${letters(280)}  `)).toBeUndefined();
  });

  test('over the limit is too_long with the limit', () => {
    expect(measured(letters(281))).toBe('too_long: 280');
    expect(measured(letters(280) + '🥐')).toBe('too_long: 280');
  });

  test('spaces only is empty', () => {
    expect(measured('   ')).toBe('empty');
  });

  test('normalizeText composes and trims', () => {
    const normalized = normalizeText('  é ');
    expect(normalized).toBe('é');
    expect(Array.from(normalized)).toHaveLength(1);
  });
});
