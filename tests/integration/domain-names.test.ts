import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type Database from 'better-sqlite3';
import { afterEach, describe, expect } from 'vitest';
import { applyMigrations } from '../../src/core/db/migrate.ts';
import { infrastructureTables } from '../support/infrastructure-tables.ts';
import { readDomainNames } from '../support/glossary.ts';
import { openTestDatabase, test } from '../support/temp-database.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const allowed = readDomainNames(join(root, 'GLOSSARY.md'));
const folders: string[] = [];

function findTablesOutsideGlossary(db: Database.Database): string[] {
  return db
    .prepare<[], { name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all()
    .map((row) => row.name)
    .filter((name) => !name.startsWith('sqlite_'))
    .filter((name) => !allowed.has(name) && !infrastructureTables.includes(name));
}

function tablesWithExtraMigration(fileName: string, sql: string): string[] {
  const folder = mkdtempSync(join(tmpdir(), 'devos-test-'));
  folders.push(folder);
  const migrations = join(folder, 'migrations');
  mkdirSync(migrations);
  writeFileSync(join(migrations, '0001_empty.sql'), '');
  writeFileSync(join(migrations, fileName), sql);
  const db = openTestDatabase(join(folder, 'db.sqlite'));
  try {
    applyMigrations(db, migrations);
    return findTablesOutsideGlossary(db);
  } finally {
    db.close();
  }
}

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('every table is a GLOSSARY term or infrastructure (FR-022)', () => {
  test('a table named deal is reported by name', () => {
    expect(tablesWithExtraMigration('0002_deal.sql', 'CREATE TABLE deal (id INTEGER);')).toEqual(['deal']);
  });

  test('an infrastructure-looking table that is not on the list is reported too', () => {
    expect(tablesWithExtraMigration('0002_other.sql', 'CREATE TABLE schema_other (id INTEGER);')).toEqual([
      'schema_other',
    ]);
  });

  test('the real migrations create only allowed tables', ({ tempDatabase }) => {
    expect(findTablesOutsideGlossary(tempDatabase.db)).toEqual([]);
  });
});
