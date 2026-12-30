import { execFile, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { drill, statusOf } from '../src/cli/drill.ts';
import type { Status } from '../src/cli/drill.ts';
import { postJson, serverOf, UnauthorizedError, UnreachableError } from '../src/cli/http-client.ts';
import { readKeychain } from '../src/cli/keychain.ts';
import type { SecretReader } from '../src/cli/keychain.ts';
import { pullLatest } from '../src/cli/pull-backup.ts';
import { ConfigError, readPullDir } from '../src/server/config.ts';

export type Git = (args: readonly string[]) => Promise<string>;
export type Fly = (args: readonly string[]) => Promise<number>;
export type ReleaseDeps = {
  git: Git;
  fly: Fly;
  env: Readonly<Record<string, string | undefined>>;
  readSecret?: SecretReader;
  wait?: (ms: number) => Promise<void>;
};

const productionDoc = fileURLToPath(new URL('../docs/production.md', import.meta.url));
const statusAttempts = 10;

export async function checkoutProblem(git: Git): Promise<string | null> {
  if ((await git(['rev-parse', '--abbrev-ref', 'HEAD'])).trim() !== 'main') return 'the branch is not main';
  if ((await git(['status', '--porcelain'])).trim() !== '') return 'there are uncommitted changes';
  await git(['fetch', '--quiet', 'origin', 'main']);
  if ((await git(['rev-parse', 'HEAD'])).trim() !== (await git(['rev-parse', 'origin/main'])).trim()) return 'main is not equal to origin/main';
  return null;
}

function rollbackSection(): string {
  try {
    const text = readFileSync(productionDoc, 'utf8');
    const start = text.indexOf('## Rollback');
    if (start === -1) throw new Error('no section');
    const end = text.indexOf('\n## ', start + 1);
    return text.slice(start, end === -1 ? undefined : end).trim();
  } catch {
    return '## Rollback\n\nRestore the backup of this release in maintenance mode and deploy the previous image (`fly releases --image`, then `fly deploy --image <ref>`), before any new write. See docs/production.md.';
  }
}

function shown(status: Status): string {
  return `events: ${String(status.events)} · last sequence: ${String(status.lastSequence)} · commit: ${status.commit ?? 'none'}`;
}

export async function runRelease(args: readonly string[], deps: ReleaseDeps): Promise<number> {
  const { values } = parseArgs({ args: [...args], options: { 'reads-changed': { type: 'boolean' } } });
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const step = (n: number, text: string): void => { console.log(`[${String(n)}/6] ${text}`); };
  const stop = (n: number, reason: string): number => {
    console.log(`[${String(n)}/6] failed: ${reason}. Nothing was deployed.`);
    return 1;
  };

  step(1, 'check the checkout…');
  const problem = await checkoutProblem(deps.git);
  if (problem !== null) return stop(1, problem);
  const head = (await deps.git(['rev-parse', 'HEAD'])).trim();
  step(1, `done: main at ${head}`);

  try {
    const server = await serverOf(deps.env, deps.readSecret);
    step(2, 'take a backup of production…');
    const taken = await postJson(server, '/backups', {});
    const name = (taken.body as { name?: unknown }).name;
    if (taken.status !== 200 || typeof name !== 'string') return stop(2, 'the backup was not taken');
    step(2, `done: ${name}`);

    step(3, 'pull the backup to the Mac…');
    const dir = readPullDir(deps.env, deps.env.HOME ?? homedir());
    const pulled = await pullLatest(server, dir);
    if (pulled.status === 'failed') return stop(3, pulled.reason);
    if (pulled.name !== name) return stop(3, `the latest backup is ${pulled.name}, not ${name}`);
    step(3, `done: ${pulled.path}`);

    step(4, 'drill with the code of this checkout…');
    const drilled = await drill(server, pulled.path, values['reads-changed'] === true);
    if (drilled.code !== 0 || drilled.server === null) return stop(4, 'the drill did not pass');
    step(4, 'done');

    step(5, `fly deploy of commit ${head}…`);
    const deployed = await deps.fly(['deploy', '--build-arg', `DEVOS_COMMIT=${head}`]);
    if (deployed !== 0) return stop(5, `fly deploy ended with ${String(deployed)}`);
    step(5, 'done');

    step(6, 'check /status…');
    let after: Status | null = null;
    for (let attempt = 0; attempt < statusAttempts && after === null; attempt += 1) {
      try {
        after = await statusOf(server);
      } catch (error) {
        if (!(error instanceof UnreachableError)) throw error;
        await wait(3000);
      }
    }
    const expected = drilled.server;
    if (after === null || after.commit !== head || after.events !== expected.events || after.lastSequence !== expected.lastSequence) {
      console.log(`[6/6] failed: production answers ${after === null ? 'nothing' : shown(after)}; expected events: ${String(expected.events)} · last sequence: ${String(expected.lastSequence)} · commit: ${head}`);
      console.log('');
      console.log(rollbackSection());
      return 1;
    }
    step(6, `done: ${shown(after)}`);
    return 0;
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      console.error(`devos: the server rejected the credential (${error.url})`);
      return 5;
    }
    if (error instanceof UnreachableError) {
      console.error(`devos: cannot reach the server at ${error.url}`);
      return 4;
    }
    if (error instanceof ConfigError && error.reason === 'missing_mac_token') {
      console.error(`devos: the Mac's token is missing from the Keychain (${error.value})`);
      return 2;
    }
    throw error;
  }
}

const realGit: Git = (args) =>
  new Promise((resolve, reject) => {
    execFile('git', [...args], { encoding: 'utf8' }, (error, stdout) => {
      if (error) reject(new Error(`git ${args.join(' ')} failed`));
      else resolve(stdout);
    });
  });

const realFly: Fly = (args) =>
  new Promise((resolve) => {
    const child = spawn('fly', [...args], { stdio: 'inherit' });
    child.on('error', () => { resolve(127); });
    child.on('close', (code) => { resolve(code ?? 1); });
  });

if (import.meta.main) {
  void runRelease(process.argv.slice(2), { git: realGit, fly: realFly, env: process.env, readSecret: readKeychain }).then((code) => {
    process.exitCode = code;
  });
}
