import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

export type Stage = {
  name: 'typecheck' | 'lint' | 'unit' | 'integration' | 'budget';
  command: string;
  args: string[];
};

export const defaultStages: readonly Stage[] = [
  { name: 'typecheck', command: 'node_modules/.bin/tsc', args: ['--noEmit'] },
  { name: 'lint', command: 'node_modules/.bin/eslint', args: ['.'] },
  {
    name: 'unit',
    command: 'node_modules/.bin/vitest',
    args: ['run', '--config', 'vitest.unit.config.ts'],
  },
  {
    name: 'integration',
    command: 'node_modules/.bin/vitest',
    args: ['run', '--config', 'vitest.integration.config.ts'],
  },
  {
    name: 'budget',
    command: 'node_modules/.bin/vitest',
    args: ['run', '--config', 'vitest.budget.config.ts'],
  },
];

const afterFast: readonly Stage['name'][] = ['integration', 'budget'];

const defaultRequiredPaths: readonly string[] = [
  'node_modules/.bin/tsc',
  'node_modules/.bin/eslint',
  'node_modules/.bin/vitest',
  'node_modules/better-sqlite3/package.json',
];

type Finished = { name: Stage['name']; code: number | null; output: string };

function runCaptured(stage: Stage, cwd: string, env: NodeJS.ProcessEnv): Promise<Finished> {
  return new Promise((done) => {
    const chunks: Buffer[] = [];
    const child = spawn(stage.command, stage.args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.on('error', (error) => {
      chunks.push(Buffer.from(`${error.message}\n`));
    });
    child.on('close', (code) => {
      done({ name: stage.name, code, output: Buffer.concat(chunks).toString('utf8') });
    });
  });
}

export async function runCheck(options: {
  cwd: string;
  fast: boolean;
  timing?: boolean;
  write: (line: string) => void;
  stages?: readonly Stage[];
  requiredPaths?: readonly string[];
}): Promise<number> {
  const { cwd, fast, write } = options;
  const missing = (options.requiredPaths ?? defaultRequiredPaths).some(
    (path) => !existsSync(join(cwd, path)),
  );
  if (missing) {
    write('dependencies not installed: run pnpm install');
    return 2;
  }
  const timing = options.timing ?? true;
  const env = timing ? process.env : { ...process.env, DEVOS_TIMING: 'off' };
  const stages = options.stages ?? defaultStages;
  const finished = await Promise.all(
    stages.filter((stage) => !afterFast.includes(stage.name)).map((stage) => runCaptured(stage, cwd, env)),
  );
  for (const stage of finished) {
    const output = stage.output.trimEnd();
    if (output !== '') for (const line of output.split('\n')) write(line);
  }
  const failed = finished.filter((stage) => stage.code !== 0).map((stage) => stage.name);
  if (failed.length > 0) {
    write(`check: FAIL at ${failed.join(', ')}`);
    return 1;
  }
  const later = fast ? [] : stages.filter((candidate) => afterFast.includes(candidate.name) && (timing || candidate.name !== 'budget'));
  for (const stage of later) {
    const result = spawnSync(stage.command, stage.args, { cwd, env, stdio: 'inherit' });
    if (result.status !== 0) {
      write(`check: FAIL at ${stage.name}`);
      return 1;
    }
  }
  if (fast) {
    write(timing ? 'check: PASS' : 'check: PASS (timing tests skipped)');
    return 0;
  }
  if (!timing) {
    write('budget: skipped (--no-timing); timing tests run on the Mac');
    write('check: PASS (timing tests skipped)');
    return 0;
  }
  recordVerifiedTree(cwd);
  write('check: PASS');
  return 0;
}

function git(cwd: string, args: string[]): string | undefined {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : undefined;
}

function recordVerifiedTree(cwd: string): void {
  if (git(cwd, ['rev-parse', '--is-inside-work-tree']) !== 'true') return;
  if (git(cwd, ['status', '--porcelain']) !== '') return;
  const tree = git(cwd, ['rev-parse', 'HEAD^{tree}']);
  const common = git(cwd, ['rev-parse', '--git-common-dir']);
  if (tree === undefined || common === undefined) return;
  const folder = join(resolve(cwd, common), 'devos');
  mkdirSync(folder, { recursive: true });
  appendFileSync(join(folder, 'verified-trees'), `${tree}\n`);
}

if (import.meta.main) {
  process.exitCode = await runCheck({
    cwd: process.cwd(),
    fast: process.argv.includes('--fast'),
    timing: !process.argv.includes('--no-timing'),
    write: (line) => {
      console.log(line);
    },
  });
}
