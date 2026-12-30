import { describe, expect, test } from 'vitest';
import { foldForm, isNear, nearMatches, normalize } from '../../../src/core/crm/vocabulary.ts';

describe('vocabulary values (R8)', () => {
  test('normalize trims, lowercases and keeps accents, in NFC', () => {
    expect(normalize('  Upwork ')).toBe('upwork');
    expect(normalize('Referido de Ana')).toBe('referido de ana');
    expect(normalize('Référido')).toBe('référido');
    expect(normalize('Réferido')).toBe('réferido');
  });

  test('foldForm drops separators and accents', () => {
    expect(foldForm('up-work')).toBe('upwork');
    expect(foldForm('Up Work')).toBe('upwork');
    expect(foldForm('up_work.')).toBe('upwork');
    expect(foldForm('référido')).toBe('referido');
  });

  test.each([
    ['upwork', 'up work', true],
    ['upwork', 'upwrok', true],
    ['upwork', 'upwards', false],
    ['ig', 'fb', false],
    ['sms', 'ses', false],
    ['whatsapp', 'whatsap', true],
    ['development', 'developmnet', true],
    ['referido', 'referído', true],
    ['upwork', 'upwork', false],
  ] as const)('isNear(%s, %s) is %s', (a, b, near) => {
    expect(isNear(a, b)).toBe(near);
  });

  test('nearMatches sorts by distance then name, keeps at most 5, and never includes an exact match', () => {
    expect(nearMatches('upwork', ['upwork', 'up work', 'upwrok', 'fiverr'])).toEqual(['up work', 'upwrok']);
    expect(nearMatches('abcdef', ['abcdeg', 'abcdex', 'abcdez', 'abcdey', 'abcdea', 'abcdeb', 'abcdef'])).toEqual([
      'abcdea',
      'abcdeb',
      'abcdeg',
      'abcdex',
      'abcdey',
    ]);
    expect(nearMatches('upwork', [])).toEqual([]);
  });
});
