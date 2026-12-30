import { describe, expect, test } from 'vitest';
import { checkoutProblem } from '../../../tooling/release.ts';

function git(answers: Record<string, string>) {
  return (args: readonly string[]): Promise<string> => Promise.resolve(answers[args.join(' ')] ?? '');
}

const clean = {
  'rev-parse --abbrev-ref HEAD': 'main\n',
  'status --porcelain': '',
  'rev-parse HEAD': 'abc123\n',
  'rev-parse origin/main': 'abc123\n',
};

describe('checkoutProblem (FR-028, R12)', () => {
  test('a branch other than main', async () => {
    expect(await checkoutProblem(git({ ...clean, 'rev-parse --abbrev-ref HEAD': 'feature\n' }))).toBe('the branch is not main');
  });

  test('uncommitted or untracked files', async () => {
    expect(await checkoutProblem(git({ ...clean, 'status --porcelain': '?? x\n' }))).toBe('there are uncommitted changes');
  });

  test('HEAD differs from origin/main', async () => {
    expect(await checkoutProblem(git({ ...clean, 'rev-parse origin/main': 'def456\n' }))).toBe('main is not equal to origin/main');
  });

  test('a clean, pushed main', async () => {
    expect(await checkoutProblem(git(clean))).toBeNull();
  });
});
