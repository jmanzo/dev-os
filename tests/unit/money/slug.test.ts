import { describe, expect, test } from 'vitest';
import { sourceSlug } from '../../../src/core/money/source.ts';

describe('sourceSlug', () => {
  test.each([
    ['upwork', 'upwork'],
    [' Upwork ', 'upwork'],
    ['referido de Ana', 'referido-de-ana'],
    ['Referido de Ána', 'referido-de-ana'],
    ['LinkedIn / ads', 'linkedin-ads'],
    ['--x--', 'x'],
    ['¡¡', ''],
  ])('%j is %j', (source, slug) => {
    expect(sourceSlug(source)).toBe(slug);
  });

  test('a 60-character source gives at most 60 characters', () => {
    expect(sourceSlug('a'.repeat(60)).length).toBeLessThanOrEqual(60);
    expect(sourceSlug('á b'.repeat(20)).length).toBeLessThanOrEqual(60);
  });
});
