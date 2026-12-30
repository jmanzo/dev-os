import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { runCheck } from '../../tooling/check.ts';
import type { Stage } from '../../tooling/check.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const folders: string[] = [];

const cleanEnv = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
);

function git(repo: string, ...args: string[]) {
  const result = spawnSync('git', args, { cwd: repo, encoding: 'utf8', env: cleanEnv });
  return { status: result.status, stdout: result.stdout.trim(), stderr: result.stderr };
}

function makeRepo(options: { hooks: boolean }): string {
  const repo = mkdtempSync(join(tmpdir(), 'devos-hooks-'));
  folders.push(repo);
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'config', 'user.name', 'Test Builder');
  git(repo, 'config', 'user.email', 'test@example.com');
  writeFileSync(join(repo, 'package.json'), JSON.stringify({ scripts: { check: 'node stub-check.js' } }));
  writeFileSync(
    join(repo, 'stub-check.js'),
    "console.log('stub check ran'); process.exit(Number(require('node:fs').readFileSync('stub-exit', 'utf8')));\n",
  );
  writeFileSync(join(repo, 'stub-exit'), '0');
  git(repo, '-c', 'core.hooksPath=/dev/null', 'commit', '-q', '--allow-empty', '-m', 'init');
  if (options.hooks) {
    cpSync(join(root, '.githooks'), join(repo, '.githooks'), { recursive: true });
    for (const hook of ['pre-commit', 'reference-transaction']) chmodSync(join(repo, '.githooks', hook), 0o755);
    git(repo, 'config', 'core.hooksPath', '.githooks');
  }
  return repo;
}

function commitFile(repo: string, name: string) {
  writeFileSync(join(repo, name), name);
  git(repo, 'add', name);
  return git(repo, 'commit', '-q', '-m', `add ${name}`);
}

function verifiedTrees(repo: string): string {
  const common = resolve(repo, git(repo, 'rev-parse', '--git-common-dir').stdout);
  return join(common, 'devos', 'verified-trees');
}

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('pre-commit hook', () => {
  test('blocks a commit when the fast check fails', () => {
    const repo = makeRepo({ hooks: true });
    git(repo, 'checkout', '-q', '-b', 'work');
    writeFileSync(join(repo, 'stub-exit'), '1');
    const before = git(repo, 'rev-parse', 'HEAD').stdout;
    const result = commitFile(repo, 'a.txt');
    expect(result.status).not.toBe(0);
    expect(result.stdout + result.stderr).toContain('stub check ran');
    expect(git(repo, 'rev-parse', 'HEAD').stdout).toBe(before);
  });

  test('allows a commit when the fast check passes', () => {
    const repo = makeRepo({ hooks: true });
    git(repo, 'checkout', '-q', '-b', 'work');
    expect(commitFile(repo, 'a.txt').status).toBe(0);
  });
});

describe('reference-transaction hook', () => {
  function branchWithCommit(repo: string): string {
    git(repo, 'checkout', '-q', '-b', 'work');
    expect(commitFile(repo, 'a.txt').status).toBe(0);
    git(repo, 'checkout', '-q', 'main');
    return git(repo, 'rev-parse', 'main').stdout;
  }

  test('refuses an unverified tree on main', () => {
    const repo = makeRepo({ hooks: true });
    const mainBefore = branchWithCommit(repo);
    const merge = git(repo, 'merge', '--ff-only', 'work');
    expect(merge.status).not.toBe(0);
    expect(merge.stderr).toContain('main only accepts commits whose tree passed');
    expect(git(repo, 'rev-parse', 'main').stdout).toBe(mainBefore);
  });

  test('accepts a verified tree on main', () => {
    const repo = makeRepo({ hooks: true });
    branchWithCommit(repo);
    const tree = git(repo, 'rev-parse', 'work^{tree}').stdout;
    const file = verifiedTrees(repo);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, `${tree}\n`);
    expect(git(repo, 'merge', '--ff-only', 'work').status).toBe(0);
  });

  test('refuses a commit made directly on main', () => {
    const repo = makeRepo({ hooks: true });
    const mainBefore = git(repo, 'rev-parse', 'main').stdout;
    expect(commitFile(repo, 'b.txt').status).not.toBe(0);
    expect(git(repo, 'rev-parse', 'main').stdout).toBe(mainBefore);
  });

  test('never refuses updates to other branches', () => {
    const repo = makeRepo({ hooks: true });
    git(repo, 'checkout', '-q', '-b', 'work');
    expect(commitFile(repo, 'a.txt').status).toBe(0);
    expect(commitFile(repo, 'c.txt').status).toBe(0);
    expect(git(repo, 'branch', 'other').status).toBe(0);
  });
});

describe('verified-trees record', () => {
  function stubStages(): Stage[] {
    return (['typecheck', 'lint', 'unit', 'integration', 'budget'] as const).map((name) => ({
      name,
      command: process.execPath,
      args: ['-e', 'process.exit(0)'],
    }));
  }

  function check(repo: string, fast: boolean): Promise<number> {
    return runCheck({ cwd: repo, fast, write: () => undefined, stages: stubStages(), requiredPaths: [] });
  }

  test('a full pass on a clean tree records the HEAD tree', async () => {
    const repo = makeRepo({ hooks: false });
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'files');
    expect(await check(repo, false)).toBe(0);
    expect(readFileSync(verifiedTrees(repo), 'utf8')).toBe(`${git(repo, 'rev-parse', 'HEAD^{tree}').stdout}\n`);
  });

  test('records nothing with an untracked file present', async () => {
    const repo = makeRepo({ hooks: false });
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'files');
    writeFileSync(join(repo, 'untracked.txt'), 'x');
    expect(await check(repo, false)).toBe(0);
    expect(existsSync(verifiedTrees(repo))).toBe(false);
  });

  test('records nothing in fast mode', async () => {
    const repo = makeRepo({ hooks: false });
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'files');
    expect(await check(repo, true)).toBe(0);
    expect(existsSync(verifiedTrees(repo))).toBe(false);
  });
});

describe('repository setup', () => {
  test('package.json installs the hooks path on prepare', () => {
    const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(manifest.scripts['prepare']).toBe('git config core.hooksPath .githooks');
  });
});
