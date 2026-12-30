import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type Database from 'better-sqlite3';
import { afterEach, describe, expect } from 'vitest';
import { applyMigrations } from '../../src/core/db/migrate.ts';
import { domainEnums } from '../../src/core/enums.ts';
import { openTestDatabase, test } from '../support/temp-database.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const folders: string[] = [];

const expected: Record<string, readonly string[]> = {
  'engagement.engagement_type': domainEnums.engagement_type ?? [],
  'engagement.stage': (domainEnums.stage ?? []).filter((value) => value !== 'closed'),
  'engagement_contact.engagement_role': domainEnums.engagement_role ?? [],
  'event.subject_kind': domainEnums.subject_kind ?? [],
  'note.note_kind': domainEnums.note_kind ?? [],
};

const checkIn = /CHECK\s*\(\s*(\w+)\s+IN\s*\(([^)]*)\)\s*\)/gi;

function findEnumMismatches(db: Database.Database): string[] {
  const found = new Map<string, string[]>();
  const tables = db
    .prepare<[], { name: string; sql: string }>("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND sql IS NOT NULL")
    .all();
  for (const table of tables) {
    for (const match of table.sql.matchAll(checkIn)) {
      const values = (match[2] ?? '').split(',').map((value) => value.trim().replace(/^'|'$/g, ''));
      if (values.every((value) => /^\d+$/.test(value))) continue;
      found.set(`${table.name}.${match[1] ?? ''}`, values);
    }
  }
  const problems: string[] = [];
  for (const column of new Set([...found.keys(), ...Object.keys(expected)])) {
    if (JSON.stringify(found.get(column) ?? null) !== JSON.stringify(expected[column] ?? null)) problems.push(column);
  }
  return problems.sort();
}

function mismatchesWith(edit: (fileName: string, sql: string) => string): string[] {
  const folder = mkdtempSync(join(tmpdir(), 'devos-test-'));
  folders.push(folder);
  const migrations = join(folder, 'migrations');
  mkdirSync(migrations);
  for (const fileName of readdirSync(join(root, 'migrations'))) {
    writeFileSync(join(migrations, fileName), edit(fileName, readFileSync(join(root, 'migrations', fileName), 'utf8')));
  }
  const db = openTestDatabase(join(folder, 'db.sqlite'));
  try {
    applyMigrations(db, migrations);
    return findEnumMismatches(db);
  } finally {
    db.close();
  }
}

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('the schema CHECK lists agree with domainEnums (R11)', () => {
  test('the real migrations agree', ({ tempDatabase }) => {
    expect(findEnumMismatches(tempDatabase.db)).toEqual([]);
  });

  test('a CHECK list with a wrong value is reported as table.column', () => {
    expect(
      mismatchesWith((fileName, sql) =>
        fileName === '0003_crm.sql' ? sql.replace("'scoped', 'ongoing'", "'scoped', 'retainer'") : sql,
      ),
    ).toEqual(['engagement.engagement_type']);
  });
});
