import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { callOperation, getRaw, localServer, serverOf } from './http-client.ts';
import type { ServerAddress } from './http-client.ts';
import { UsageError } from './main.ts';
import { repoRoot } from './repo-root.ts';
import type { CliDeps, Env } from './main.ts';

const serverMain = fileURLToPath(new URL('../server/main.ts', import.meta.url));
const listening = /devos: listening on http:\/\/\S+:(\d+)/;
const shownPerRead = 3;

function shown(value: unknown): string {
  return value === undefined ? 'nothing' : JSON.stringify(value);
}

type Read = { label: string; body: unknown };

const authVariables = /^DEVOS_(TOKEN_|PUBLIC_URL$|SIGNING_KEY$|GITHUB_|REDIRECT_URIS$|SERVER_URL$|KEYCHAIN_ITEM$)/;

function copyEnv(dir: string): Record<string, string | undefined> {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !authVariables.test(name)));
  return { ...env, DEVOS_DATA_DIR: dir, DEVOS_HOST: '127.0.0.1', DEVOS_PORT: '0', DEVOS_BACKUP_DIR: join(dir, 'backups') };
}

export type Status = { events: number; lastSequence: number; commit: string | null };

export async function statusOf(server: ServerAddress): Promise<Status> {
  const response = await getRaw(server, '/status');
  const body = (await response.json()) as Partial<Status>;
  return { events: Number(body.events), lastSequence: Number(body.lastSequence), commit: typeof body.commit === 'string' ? body.commit : null };
}

function shownStatus(status: Status): string {
  return `events: ${String(status.events)} · last sequence: ${String(status.lastSequence)}`;
}

function startCopy(dir: string): { child: ChildProcess; port: Promise<number>; exited: Promise<void> } {
  const child = spawn(process.execPath, [serverMain], {
    cwd: repoRoot,
    env: copyEnv(dir),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  const exited = new Promise<void>((resolve) => child.once('close', () => { resolve(); }));
  const port = new Promise<number>((resolve, reject) => {
    const read = (chunk: Buffer): void => {
      output += chunk.toString();
      const match = listening.exec(output);
      if (match) resolve(Number(match[1]));
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    void exited.then(() => { reject(new Error(`the temporary server ended before it was listening:\n${output}`)); });
  });
  return { child, port, exited };
}

export function differences(live: unknown, restored: unknown, path = ''): string[] {
  if (JSON.stringify(live) === JSON.stringify(restored)) return [];
  const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
  if (isObject(live) && isObject(restored) && Array.isArray(live) === Array.isArray(restored)) {
    const keys = [...new Set([...Object.keys(live), ...Object.keys(restored)])];
    return keys.flatMap((key) => differences(live[key], restored[key], Array.isArray(live) ? `${path}[${key}]` : `${path}.${key}`));
  }
  return [`${path === '' ? '(whole)' : path}: live ${shown(live)}, restored ${shown(restored)}`];
}

function engagementIds(standup: unknown): string[] {
  const blocks = (standup as { engagements?: { engagementId?: unknown }[] }).engagements ?? [];
  return blocks.flatMap((block) => (typeof block.engagementId === 'string' ? [block.engagementId] : []));
}

async function readAll(address: ServerAddress, ids: readonly string[], standup?: unknown): Promise<Read[]> {
  const reads: Read[] = [{ label: 'standup', body: standup ?? (await callOperation(address, 'standup', {})) }];
  for (const engagementId of ids) reads.push({ label: `engagement_brief ${engagementId}`, body: await callOperation(address, 'engagement_brief', { engagementId }) });
  return reads;
}

export type DrillResult = { code: number; server: Status | null; copy: Status | null };

export async function drill(live: ServerAddress, backup: string, readsChanged: boolean): Promise<DrillResult> {
  if (!existsSync(backup)) {
    console.log(`The backup does not exist: ${backup}`);
    return { code: 1, server: null, copy: null };
  }
  const liveStatus = await statusOf(live);
  const liveStandup = await callOperation(live, 'standup', {});
  const dir = mkdtempSync(join(tmpdir(), 'devos-drill-'));
  let copy: ReturnType<typeof startCopy> | undefined;
  try {
    copyFileSync(backup, join(dir, 'devos.sqlite'));
    copy = startCopy(dir);
    let port: number;
    try {
      port = await copy.port;
    } catch (error) {
      console.log(`server: ${shownStatus(liveStatus)}`);
      console.log(`The backup is not usable: ${error instanceof Error ? error.message : String(error)}`);
      return { code: 1, server: liveStatus, copy: null };
    }
    const restored = localServer('127.0.0.1', port);
    const copyStatus = await statusOf(restored);
    console.log(`server: ${shownStatus(liveStatus)}`);
    console.log(`backup: ${shownStatus(copyStatus)}`);
    const dataEqual = copyStatus.events === liveStatus.events && copyStatus.lastSequence === liveStatus.lastSequence;
    if (!dataEqual) console.log('The data does not match: the backup does not have the same events as the server.');
    const restoredStandup = await callOperation(restored, 'standup', {});
    const ids = [...new Set([...engagementIds(liveStandup), ...engagementIds(restoredStandup)])];
    const liveReads = await readAll(live, ids, liveStandup);
    const restoredReads = await readAll(restored, ids, restoredStandup);
    const found = liveReads.flatMap((read, index) => {
      const diff = differences(read.body, restoredReads[index]?.body);
      return diff.length === 0 ? [] : [{ label: read.label, diff }];
    });
    if (found.length === 0) {
      if (dataEqual) console.log(`same: standup and ${String(ids.length)} engagement_brief match the backup`);
      return { code: dataEqual ? 0 : 1, server: liveStatus, copy: copyStatus };
    }
    console.log(readsChanged ? 'expected differences:' : 'The backup does not match the live server:');
    for (const { label, diff } of found) {
      console.log(`  ${label}:`);
      for (const line of diff.slice(0, shownPerRead)) console.log(`    ${line}`);
      if (diff.length > shownPerRead) console.log(`    … and ${String(diff.length - shownPerRead)} more differences`);
    }
    return { code: dataEqual && readsChanged ? 0 : 1, server: liveStatus, copy: copyStatus };
  } finally {
    if (copy) {
      copy.child.kill('SIGTERM');
      await copy.exited;
    }
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function runDrill(args: readonly string[], env: Env, deps: CliDeps = {}): Promise<number> {
  const { positionals, values } = parseArgs({ args: [...args], allowPositionals: true, options: { 'reads-changed': { type: 'boolean' } } });
  const backup = positionals[0];
  if (backup === undefined || positionals.length > 1) throw new UsageError('drill needs a backup');
  const live = await serverOf(env, deps.readSecret);
  return (await drill(live, backup, values['reads-changed'] === true)).code;
}
