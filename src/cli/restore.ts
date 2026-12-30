import { copyFileSync, existsSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type Database from 'better-sqlite3';
import { OwnedError, openOwnedDatabase } from '../core/db/open-database.ts';
import { readConfig } from '../server/config.ts';
import { UsageError } from './main.ts';
import { repoRoot } from './repo-root.ts';
import type { Env } from './main.ts';

const migrationsDir = fileURLToPath(new URL('../../migrations', import.meta.url));
const suffixes = ['', '-wal', '-shm'];

function stamp(now: Date): string {
  return now.toISOString().replace(/\.\d{3}Z$/, 'Z').replace(/[-:]/g, '');
}

function backupProblem(path: string): string | undefined {
  let db: Database.Database | undefined;
  try {
    db = openOwnedDatabase(path);
    const integrity = db.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') return `integrity_check: ${String(integrity)}`;
    const applied = new Set(
      db
        .prepare<[], { number: number; name: string }>('SELECT number, name FROM schema_migration')
        .all()
        .map((row) => `${String(row.number).padStart(4, '0')}_${row.name}.sql`),
    );
    const missing = readdirSync(migrationsDir).filter((name) => name.endsWith('.sql') && !applied.has(name));
    return missing.length === 0 ? undefined : `missing migrations: ${missing.join(', ')}`;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  } finally {
    db?.close();
  }
}

export function runRestore(args: readonly string[], env: Env): Promise<number> {
  const { positionals } = parseArgs({ args: [...args], allowPositionals: true });
  const backup = positionals[0];
  if (backup === undefined || positionals.length > 1) throw new UsageError('restore needs a backup');
  if (!existsSync(backup)) {
    console.log(`The backup does not exist: ${backup}`);
    return Promise.resolve(1);
  }
  const config = readConfig(env, repoRoot);
  let live: Database.Database | undefined;
  try {
    live = openOwnedDatabase(config.databasePath);
  } catch (error) {
    if (!(error instanceof OwnedError)) throw error;
    console.log(`A server is using the database (${config.databasePath}). Stop it before you restore; nothing was changed.`);
    return Promise.resolve(3);
  }
  const staging = `${config.databasePath}.restoring`;
  try {
    copyFileSync(backup, staging);
    const problem = backupProblem(staging);
    if (problem !== undefined) {
      console.log(`The backup is not usable: ${problem}. Nothing was changed.`);
      return Promise.resolve(1);
    }
    live.close();
    live = undefined;
    const kept = `${config.databasePath}.before-restore-${stamp(new Date())}`;
    for (const suffix of suffixes) {
      if (existsSync(`${config.databasePath}${suffix}`)) renameSync(`${config.databasePath}${suffix}`, `${kept}${suffix}`);
    }
    renameSync(staging, config.databasePath);
    console.log(`Restored from ${backup}.`);
    console.log(`The previous database is kept at ${kept}`);
    return Promise.resolve(0);
  } finally {
    live?.close();
    for (const suffix of suffixes) rmSync(`${staging}${suffix}`, { force: true });
  }
}
