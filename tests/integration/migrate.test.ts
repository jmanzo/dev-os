import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { applyMigrations, MigrationError } from '../../src/core/db/migrate.ts';
import { openDatabase } from '../../src/core/db/open-database.ts';

const realMigrations = fileURLToPath(new URL('../../migrations', import.meta.url));
let folder = '';
let migrations = '';
let db: Database.Database;

function write(fileName: string, contents: string): void {
  writeFileSync(join(migrations, fileName), contents);
}

function tableNames(): string[] {
  return db
    .prepare<[], { name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all()
    .map((row) => row.name);
}

function failure(run: () => unknown): MigrationError {
  try {
    run();
  } catch (error) {
    if (error instanceof MigrationError) return error;
    throw error;
  }
  throw new Error('expected a MigrationError');
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'devos-test-'));
  migrations = join(folder, 'migrations');
  mkdirSync(migrations);
  db = openDatabase(join(folder, 'db.sqlite'));
});

afterEach(() => {
  db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('applyMigrations', () => {
  test('applies pending migrations in order and records them', () => {
    write('0001_a.sql', 'CREATE TABLE a (id INTEGER);');
    write('0002_b.sql', 'CREATE TABLE b (id INTEGER);');
    expect(applyMigrations(db, migrations)).toEqual([
      { number: 1, name: 'a' },
      { number: 2, name: 'b' },
    ]);
    const rows = db
      .prepare<[], { number: number; name: string; checksum: string; applied_at: string }>(
        'SELECT number, name, checksum, applied_at FROM schema_migration ORDER BY number',
      )
      .all();
    expect(rows.map((row) => row.number)).toEqual([1, 2]);
    for (const row of rows) {
      expect(row.checksum).not.toBe('');
      expect(row.applied_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    }
  });

  test('applies nothing the second time', () => {
    write('0001_a.sql', 'CREATE TABLE a (id INTEGER);');
    applyMigrations(db, migrations);
    expect(applyMigrations(db, migrations)).toEqual([]);
  });

  test('leaves the database as it was when a migration fails', () => {
    write('0001_a.sql', 'CREATE TABLE a (id INTEGER);');
    write('0002_b.sql', 'CREATE TABLE b (id INTEGER); CREATE TABLE broken (;');
    const error = failure(() => applyMigrations(db, migrations));
    expect(error.reason).toBe('failed');
    expect(error.migration).toBe('0002_b.sql');
    expect(tableNames()).toEqual(['a', 'schema_migration']);
    expect(db.prepare('SELECT number FROM schema_migration').all()).toEqual([{ number: 1 }]);
  });

  test('a migration that leaves an orphan reference fails and stores nothing (R9)', () => {
    write('0001_a.sql', 'CREATE TABLE a (id TEXT PRIMARY KEY);');
    write('0002_orphan.sql', "CREATE TABLE b (id TEXT PRIMARY KEY, a_id TEXT REFERENCES a (id)); INSERT INTO b VALUES ('b1', 'missing');");
    const error = failure(() => applyMigrations(db, migrations));
    expect(error.reason).toBe('failed');
    expect(error.migration).toBe('0002_orphan.sql');
    expect(tableNames()).toEqual(['a', 'schema_migration']);
  });

  test.each([1, 0])('the foreign_keys setting %s is restored, after success and after failure', (setting) => {
    db.pragma(`foreign_keys = ${String(setting)}`);
    write('0001_a.sql', 'CREATE TABLE a (id TEXT PRIMARY KEY);');
    applyMigrations(db, migrations);
    expect(db.pragma('foreign_keys', { simple: true })).toBe(setting);
    write('0002_broken.sql', 'CREATE TABLE broken (;');
    failure(() => applyMigrations(db, migrations));
    expect(db.pragma('foreign_keys', { simple: true })).toBe(setting);
  });

  test('refuses a migration numbered below an applied one', () => {
    write('0001_a.sql', 'CREATE TABLE a (id INTEGER);');
    write('0003_c.sql', 'CREATE TABLE c (id INTEGER);');
    applyMigrations(db, migrations);
    write('0002_x.sql', 'CREATE TABLE x (id INTEGER);');
    const error = failure(() => applyMigrations(db, migrations));
    expect(error.reason).toBe('out_of_order');
    expect(tableNames()).not.toContain('x');
  });

  test('refuses an applied migration whose file was edited', () => {
    write('0001_a.sql', 'CREATE TABLE a (id INTEGER);');
    applyMigrations(db, migrations);
    write('0001_a.sql', 'CREATE TABLE a (id INTEGER, extra TEXT);');
    expect(failure(() => applyMigrations(db, migrations)).reason).toBe('changed');
  });

  test('applies the real migrations', () => {
    expect(applyMigrations(db, realMigrations)).toEqual([
      { number: 1, name: 'empty' },
      { number: 2, name: 'event' },
      { number: 3, name: 'crm' },
      { number: 4, name: 'work' },
      { number: 5, name: 'no_agent_kind' },
      { number: 6, name: 'task_estimate' },
      { number: 7, name: 'source_subject' },
      { number: 8, name: 'lead' },
      { number: 9, name: 'release_check' },
    ]);
  });

  test('openDatabase enables foreign keys, WAL and a busy timeout', () => {
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(db.pragma('busy_timeout', { simple: true })).toBe(5000);
  });
});
