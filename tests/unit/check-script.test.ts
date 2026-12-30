import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { defaultStages, runCheck } from '../../tooling/check.ts';
import type { Stage } from '../../tooling/check.ts';

const names = ['typecheck', 'lint', 'unit', 'integration', 'budget'] as const;
const folders: string[] = [];

function freshFolder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'devos-unit-'));
  folders.push(dir);
  return dir;
}

const parallel = ['typecheck', 'lint', 'unit'] as const;

function stageScript(dir: string, name: string, failing: readonly string[], barrier: boolean): string {
  const log = JSON.stringify(join(dir, 'log'));
  const wait = barrier && (parallel as readonly string[]).includes(name)
    ? `fs.writeFileSync(${JSON.stringify(join(dir, 'started-'))} + '${name}', ''); const until = Date.now() + 5000; while (${JSON.stringify(parallel)}.some((other) => !fs.existsSync(${JSON.stringify(join(dir, 'started-'))} + other))) { if (Date.now() > until) { fs.appendFileSync(${log}, 'alone-${name}\\n'); break; } }`
    : '';
  return `const fs = require('node:fs'); ${wait} fs.appendFileSync(${log}, '${name}\\n'); fs.appendFileSync(${log}, 'DEVOS_TIMING=' + (process.env.DEVOS_TIMING ?? '') + ' in ${name}\\n'); process.stdout.write('out of ${name}\\n'); process.exit(${failing.includes(name) ? '1' : '0'});`;
}

function stubStages(dir: string, failing: readonly string[], barrier = false): Stage[] {
  return names.map((name) => ({ name, command: process.execPath, args: ['-e', stageScript(dir, name, failing, barrier)] }));
}

function ran(dir: string): string[] {
  try {
    return readFileSync(join(dir, 'log'), 'utf8').trim().split('\n').filter((line) => line !== '' && !line.startsWith('DEVOS_TIMING='));
  } catch {
    return [];
  }
}

function timingSeen(dir: string): string[] {
  try {
    return readFileSync(join(dir, 'log'), 'utf8').trim().split('\n').filter((line) => line.startsWith('DEVOS_TIMING='));
  } catch {
    return [];
  }
}

async function run(dir: string, options: { fast?: boolean; timing?: boolean; failing?: string[]; barrier?: boolean; requiredPaths?: string[] }) {
  const lines: string[] = [];
  const code = await runCheck({
    cwd: dir,
    fast: options.fast ?? false,
    timing: options.timing ?? true,
    write: (line) => lines.push(line),
    stages: stubStages(dir, options.failing ?? [], options.barrier),
    requiredPaths: options.requiredPaths ?? [],
  });
  return { code, lines };
}

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('runCheck', () => {
  test('passes when every stage passes, then integration, then budget', async () => {
    const dir = freshFolder();
    const { code, lines } = await run(dir, {});
    expect(code).toBe(0);
    expect(lines.at(-1)).toBe('check: PASS');
    expect(ran(dir).slice(0, 3).sort()).toEqual([...parallel].sort());
    expect(ran(dir).slice(3)).toEqual(['integration', 'budget']);
  });

  test('runs typecheck, lint and unit at the same time', async () => {
    const dir = freshFolder();
    const { code } = await run(dir, { fast: true, barrier: true });
    expect(code).toBe(0);
    expect(ran(dir).filter((line) => line.startsWith('alone-'))).toEqual([]);
  });

  test('prints each stage output whole, in stage order', async () => {
    const dir = freshFolder();
    const { lines } = await run(dir, { fast: true });
    expect(lines.filter((line) => line.startsWith('out of '))).toEqual(['out of typecheck', 'out of lint', 'out of unit']);
  });

  test.each(parallel)('fails at %s, still finishes the other fast stages, and skips integration', async (failing) => {
    const dir = freshFolder();
    const { code, lines } = await run(dir, { failing: [failing] });
    expect(code).toBe(1);
    expect(lines.at(-1)).toBe(`check: FAIL at ${failing}`);
    expect(ran(dir).sort()).toEqual([...parallel].sort());
  });

  test('names every fast stage that failed, in stage order', async () => {
    const dir = freshFolder();
    const { code, lines } = await run(dir, { failing: ['unit', 'typecheck'] });
    expect(code).toBe(1);
    expect(lines.at(-1)).toBe('check: FAIL at typecheck, unit');
  });

  test('fails at integration after the fast stages pass and skips budget', async () => {
    const dir = freshFolder();
    const { code, lines } = await run(dir, { failing: ['integration'] });
    expect(code).toBe(1);
    expect(lines.at(-1)).toBe('check: FAIL at integration');
    expect(ran(dir)).toHaveLength(4);
    expect(ran(dir)).not.toContain('budget');
  });

  test('fails at budget after integration passes', async () => {
    const dir = freshFolder();
    const { code, lines } = await run(dir, { failing: ['budget'] });
    expect(code).toBe(1);
    expect(lines.at(-1)).toBe('check: FAIL at budget');
    expect(ran(dir).at(-1)).toBe('budget');
  });

  test('fast mode skips integration and budget', async () => {
    const dir = freshFolder();
    const { code, lines } = await run(dir, { fast: true });
    expect(code).toBe(0);
    expect(lines.at(-1)).toBe('check: PASS');
    expect(ran(dir).sort()).toEqual([...parallel].sort());
  });

  test('reports missing dependencies and runs no stage', async () => {
    const dir = freshFolder();
    const { code, lines } = await run(dir, { requiredPaths: ['node_modules/.bin/tsc'] });
    expect(code).toBe(2);
    expect(lines.at(-1)).toBe('dependencies not installed: run pnpm install');
    expect(ran(dir)).toEqual([]);
  });

  test('default stages are the project tools in order, the budget test on its own last', () => {
    expect(defaultStages.map((stage) => [stage.name, stage.command, ...stage.args])).toEqual([
      ['typecheck', 'node_modules/.bin/tsc', '--noEmit'],
      ['lint', 'node_modules/.bin/eslint', '.'],
      ['unit', 'node_modules/.bin/vitest', 'run', '--config', 'vitest.unit.config.ts'],
      ['integration', 'node_modules/.bin/vitest', 'run', '--config', 'vitest.integration.config.ts'],
      ['budget', 'node_modules/.bin/vitest', 'run', '--config', 'vitest.budget.config.ts'],
    ]);
  });
});

function gitIn(dir: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe' }).trim();
}

function cleanRepository(): string {
  const dir = freshFolder();
  gitIn(dir, 'init', '-q', '-b', 'main');
  writeFileSync(join(dir, '.gitignore'), 'log\nstarted-*\n');
  gitIn(dir, 'add', '.');
  gitIn(dir, 'commit', '-q', '-m', 'clean');
  return dir;
}

function verifiedTrees(dir: string): string[] {
  const file = join(dir, gitIn(dir, 'rev-parse', '--git-common-dir'), 'devos', 'verified-trees');
  return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean) : [];
}

describe('runCheck with --no-timing (spec 012)', () => {
  test('every stage that starts sees DEVOS_TIMING=off', async () => {
    const dir = freshFolder();
    await run(dir, { timing: false });
    expect(timingSeen(dir).sort()).toEqual(['integration', 'lint', 'typecheck', 'unit'].map((name) => `DEVOS_TIMING=off in ${name}`));
  });

  test('with timing on, no stage sees DEVOS_TIMING', async () => {
    const dir = freshFolder();
    const inherited = process.env['DEVOS_TIMING'];
    delete process.env['DEVOS_TIMING'];
    try {
      await run(dir, {});
    } finally {
      if (inherited !== undefined) process.env['DEVOS_TIMING'] = inherited;
    }
    expect(timingSeen(dir).sort()).toEqual(['budget', 'integration', 'lint', 'typecheck', 'unit'].map((name) => `DEVOS_TIMING= in ${name}`));
  });

  test('the budget stage never starts, and the check says so', async () => {
    const dir = freshFolder();
    const { code, lines } = await run(dir, { timing: false });
    expect(code).toBe(0);
    expect(ran(dir)).not.toContain('budget');
    expect(lines.slice(-2)).toEqual(['budget: skipped (--no-timing); timing tests run on the Mac', 'check: PASS (timing tests skipped)']);
  });

  test('a failure still names its stage', async () => {
    const dir = freshFolder();
    const { code, lines } = await run(dir, { timing: false, failing: ['integration'] });
    expect(code).toBe(1);
    expect(lines.at(-1)).toBe('check: FAIL at integration');
  });

  test('a pass on a clean tree records no verified tree', async () => {
    const dir = cleanRepository();
    expect((await run(dir, { timing: false })).code).toBe(0);
    expect(verifiedTrees(dir)).toEqual([]);
  });

  test('with timing on, a pass on a clean tree records the tree', async () => {
    const dir = cleanRepository();
    expect((await run(dir, {})).code).toBe(0);
    expect(verifiedTrees(dir)).toEqual([gitIn(dir, 'rev-parse', 'HEAD^{tree}')]);
  });

  test('with --fast, only the fast stages run, each with DEVOS_TIMING=off', async () => {
    const dir = freshFolder();
    const { code, lines } = await run(dir, { fast: true, timing: false });
    expect(code).toBe(0);
    expect(ran(dir).sort()).toEqual([...parallel].sort());
    expect(timingSeen(dir).sort()).toEqual(['lint', 'typecheck', 'unit'].map((name) => `DEVOS_TIMING=off in ${name}`));
    expect(lines.at(-1)).toBe('check: PASS (timing tests skipped)');
  });
});
