import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { alertKinds } from '../../../src/core/daily/alerts.ts';
import { readDomainNames } from '../../support/glossary.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const names = readDomainNames(join(root, 'GLOSSARY.md'));

function kindsOutsideGlossary(kinds: readonly string[]): string[] {
  return kinds.filter((kind) => !names.has(kind));
}

describe('alert kinds are GLOSSARY values (FR-034, R15)', () => {
  test('the rule bites: a kind that is not in the term Alert is reported by name', () => {
    expect(kindsOutsideGlossary([...alertKinds, 'stale_engagement'])).toEqual(['stale_engagement']);
  });

  test('backup_failed is an alert kind and a value of the term Alert', () => {
    expect(alertKinds).toContain('backup_failed');
    expect(names.has('backup_failed')).toBe(true);
  });

  test('every alert kind is a value of the term Alert', () => {
    expect(kindsOutsideGlossary(alertKinds)).toEqual([]);
  });
});
