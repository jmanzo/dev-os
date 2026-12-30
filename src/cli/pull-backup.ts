import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { parseArgs } from 'node:util';
import type Database from 'better-sqlite3';
import { isBackupName, sha256Of } from '../core/daily/backup.ts';
import { openCopyReadOnly } from '../core/db/open-database.ts';
import { pullMarker, readPullDir } from '../server/config.ts';
import { getRaw, postJson, serverOf } from './http-client.ts';
import type { ServerAddress } from './http-client.ts';
import type { CliDeps, Env } from './main.ts';

export type Pulled = { status: 'pulled' | 'already'; name: string; path: string; sha256: string } | { status: 'failed'; reason: string };

function integrityOf(path: string): string {
  let db: Database.Database | undefined;
  try {
    db = openCopyReadOnly(path);
    return String(db.pragma('integrity_check', { simple: true }));
  } catch (error) {
    return error instanceof Error ? error.constructor.name : 'error';
  } finally {
    db?.close();
  }
}

function markPullFolder(dir: string): void {
  const marker = join(dir, pullMarker);
  if (!existsSync(marker)) writeFileSync(marker, 'Backups pulled from production by devos pull-backup. A server started without DEVOS_BACKUP_DIR writes its own backups to ~/DevOS-dev-backups instead.\n');
}

async function confirm(server: ServerAddress, name: string, sha256: string): Promise<string | null> {
  const confirmed = await postJson(server, '/backups/pulled', { name, sha256 });
  return confirmed.status === 200 ? null : `the server did not record the copy (${String(confirmed.status)})`;
}

export async function pullLatest(server: ServerAddress, dir: string): Promise<Pulled> {
  const response = await getRaw(server, '/backups/latest');
  if (response.status === 404) {
    await response.body?.cancel();
    return { status: 'failed', reason: 'the server has no backups' };
  }
  const name = response.headers.get('x-devos-backup-name') ?? '';
  const expected = response.headers.get('x-devos-backup-sha256') ?? '';
  if (response.status !== 200 || !isBackupName(name) || !/^[0-9a-f]{64}$/.test(expected) || response.body === null) {
    await response.body?.cancel();
    return { status: 'failed', reason: `unexpected answer from the server (${String(response.status)})` };
  }
  mkdirSync(dir, { recursive: true });
  const path = join(dir, name);
  if (existsSync(path)) {
    await response.body.cancel();
    if (sha256Of(path) !== expected) return { status: 'failed', reason: `a different file already exists with the name ${name} in ${dir}; it is not replaced` };
    const problem = await confirm(server, name, expected);
    if (problem !== null) return { status: 'failed', reason: problem };
    markPullFolder(dir);
    return { status: 'already', name, path, sha256: expected };
  }
  const partial = `${path}.partial`;
  try {
    const hash = createHash('sha256');
    const counted = Readable.fromWeb(response.body as NodeReadableStream<Uint8Array>);
    counted.on('data', (chunk: Buffer) => hash.update(chunk));
    await pipeline(counted, createWriteStream(partial));
    const actual = hash.digest('hex');
    if (actual !== expected) return { status: 'failed', reason: "the downloaded copy does not match the server's hash" };
    const integrity = integrityOf(partial);
    if (integrity !== 'ok') return { status: 'failed', reason: `integrity_check: ${integrity}` };
    renameSync(partial, path);
  } finally {
    rmSync(partial, { force: true });
  }
  const problem = await confirm(server, name, expected);
  if (problem !== null) return { status: 'failed', reason: problem };
  markPullFolder(dir);
  return { status: 'pulled', name, path, sha256: expected };
}

export async function runPullBackup(args: readonly string[], env: Env, deps: CliDeps = {}): Promise<number> {
  const { values } = parseArgs({ args: [...args], options: { dir: { type: 'string' } } });
  const home = env.HOME ?? homedir();
  const dir = readPullDir({ ...env, ...(values.dir === undefined ? {} : { DEVOS_BACKUP_DIR: values.dir }) }, home);
  const server = await serverOf(env, deps.readSecret);
  const pulled = await pullLatest(server, dir);
  switch (pulled.status) {
    case 'failed':
      console.log(`The backup was not pulled: ${pulled.reason}. No partial file was left.`);
      return 1;
    case 'already':
      console.log(`already here: ${pulled.name}`);
      return 0;
    case 'pulled':
      console.log(`backup: ${pulled.path}`);
      return 0;
  }
}
