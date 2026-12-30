import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const root = fileURLToPath(new URL('../..', import.meta.url));

function git(...args: string[]) {
  return spawnSync('git', args, { cwd: root, encoding: 'utf8' });
}

describe('data/ is ignored by git (FR-016, FR-017)', () => {
  test.each(['data/devos.sqlite', 'data/devos.sql'])('%s is ignored', (path) => {
    expect(git('check-ignore', '-q', path).status, `${path} is not ignored`).toBe(0);
  });

  test('the placeholder stays tracked', () => {
    expect(git('check-ignore', '-q', 'data/.gitkeep').status).toBe(1);
  });

  test('only the placeholder is tracked under data/', () => {
    expect(git('ls-files', 'data/').stdout.trim()).toBe('data/.gitkeep');
  });
});
