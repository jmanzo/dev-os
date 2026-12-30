import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type Database from 'better-sqlite3';

export type MigrationFile = { fileName: string; contents: string };
export type MigrationRow = { number: number; name: string; checksum: string };
export type PlannedMigration = MigrationFile & { number: number; name: string; checksum: string };
export type MigrationReason = 'invalid_name' | 'out_of_order' | 'missing' | 'changed' | 'failed';
export type AppliedMigration = { number: number; name: string };

const fileNamePattern = /^(\d{4})_([a-z0-9_]+)\.sql$/;

export class MigrationError extends Error {
  readonly reason: MigrationReason;
  readonly migration: string;

  constructor(reason: MigrationReason, migration: string, options?: ErrorOptions) {
    super(`migration ${migration}: ${reason}`, options);
    this.reason = reason;
    this.migration = migration;
  }
}

function checksumOf(contents: string): string {
  return createHash('sha256').update(contents).digest('hex');
}

function fileNameOf(row: MigrationRow): string {
  return `${String(row.number).padStart(4, '0')}_${row.name}.sql`;
}

export function planMigrations(
  files: readonly MigrationFile[],
  applied: readonly MigrationRow[],
): PlannedMigration[] {
  const parsed = files.map((file) => {
    const match = fileNamePattern.exec(file.fileName);
    if (!match) throw new MigrationError('invalid_name', file.fileName);
    return {
      ...file,
      number: Number(match[1]),
      name: match[2] ?? '',
      checksum: checksumOf(file.contents),
    };
  });
  const byNumber = new Map(parsed.map((file) => [file.number, file]));

  for (const row of applied) {
    const file = byNumber.get(row.number);
    if (!file) throw new MigrationError('missing', fileNameOf(row));
    if (file.checksum !== row.checksum) throw new MigrationError('changed', file.fileName);
  }

  const appliedNumbers = new Set(applied.map((row) => row.number));
  const highestApplied = Math.max(0, ...appliedNumbers);
  const pending = parsed.filter((file) => !appliedNumbers.has(file.number));
  for (const file of pending) {
    if (file.number < highestApplied) throw new MigrationError('out_of_order', file.fileName);
  }
  return pending.sort((a, b) => a.number - b.number);
}

export function applyMigrations(db: Database.Database, dir: string): AppliedMigration[] {
  db.exec(
    'CREATE TABLE IF NOT EXISTS schema_migration (number INTEGER PRIMARY KEY, name TEXT NOT NULL, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)',
  );
  const files = readdirSync(dir)
    .filter((fileName) => !fileName.startsWith('.'))
    .sort()
    .map((fileName) => ({ fileName, contents: readFileSync(join(dir, fileName), 'utf8') }));
  const applied = db
    .prepare<[], MigrationRow>('SELECT number, name, checksum FROM schema_migration')
    .all();
  const pending = planMigrations(files, applied);

  const record = db.prepare(
    'INSERT INTO schema_migration (number, name, checksum, applied_at) VALUES (?, ?, ?, ?)',
  );
  const results: AppliedMigration[] = [];
  const foreignKeys = db.pragma('foreign_keys', { simple: true }) as number;
  try {
    for (const migration of pending) {
      db.pragma('foreign_keys = OFF');
      const run = db.transaction(() => {
        db.exec(migration.contents);
        const orphans = db.pragma('foreign_key_check') as unknown[];
        if (orphans.length > 0) throw new Error(`foreign key check failed: ${JSON.stringify(orphans[0])}`);
        record.run(migration.number, migration.name, migration.checksum, new Date().toISOString());
      });
      try {
        run.immediate();
      } catch (error) {
        throw new MigrationError('failed', migration.fileName, { cause: error });
      }
      results.push({ number: migration.number, name: migration.name });
    }
  } finally {
    db.pragma(`foreign_keys = ${String(foreignKeys)}`);
  }
  return results;
}
