import { describe, expect, test } from 'vitest';
import { checkDocumentPath, checkFolder } from '../../../src/core/work/paths.ts';

describe('the engagement folder, checked by its form only (R7, FR-018)', () => {
  test.each([
    ['/Users/x/DEV/projects/acme', undefined],
    ['/', undefined],
    ['relative/x', 'not_absolute'],
    ['x', 'not_absolute'],
    ['/a/./b', 'not_normalized'],
    ['/a/../b', 'not_normalized'],
    ['/a/b/', 'not_normalized'],
    ['//a/b', 'not_normalized'],
    ['/a//b', 'not_normalized'],
  ])('%s → %s', (path, rule) => {
    expect(checkFolder(path)).toBe(rule);
  });

  test('a folder that does not exist on this disk passes', () => {
    expect(checkFolder('/Users/nobody-here/DEV/projects/never-made')).toBeUndefined();
  });
});

describe('a document path, checked by its form only', () => {
  const folder = '/Users/x/DEV/projects/acme';

  test.each([
    ['notes/plan.md', undefined],
    ['proposal.md', undefined],
    ['/abs', 'absolute_path'],
    ['../x.md', 'parent_segment'],
    ['a/../b', 'parent_segment'],
    ['notes/../../x.md', 'parent_segment'],
    ['a//b', 'not_normalized'],
    ['./x.md', 'not_normalized'],
    ['notes/./x.md', 'not_normalized'],
    ['notes/', 'not_normalized'],
  ])('%s → %s', (path, rule) => {
    expect(checkDocumentPath(folder, path)).toBe(rule);
  });

  test('a file that does not exist on this disk passes', () => {
    expect(checkDocumentPath(folder, 'never/made.md')).toBeUndefined();
  });
});
