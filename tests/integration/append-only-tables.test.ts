import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { afterEach, describe, expect } from 'vitest';
import { applyMigrations } from '../../src/core/db/migrate.ts';
import { test, write } from '../support/event-store-fixture.ts';
import { infrastructureTables } from '../support/infrastructure-tables.ts';
import { openTestDatabase } from '../support/temp-database.ts';

const folders: string[] = [];

type Trigger = { name: string; sql: string };

function requiredTriggers(table: string): { name: string; pattern: RegExp }[] {
  const quoted = `"?${table}"?`;
  return [
    {
      name: `${table}_no_update`,
      pattern: new RegExp(String.raw`BEFORE\s+UPDATE\s+ON\s+${quoted}\s`, 'i'),
    },
    { name: `${table}_no_delete`, pattern: new RegExp(String.raw`BEFORE\s+DELETE\s+ON\s+${quoted}\s`, 'i') },
    { name: `${table}_no_replace`, pattern: new RegExp(String.raw`BEFORE\s+INSERT\s+ON\s+${quoted}\s`, 'i') },
  ];
}

function findUnprotectedTables(db: Database.Database): string[] {
  const tables = db
    .prepare<[], { name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all()
    .map((row) => row.name)
    .filter((name) => !name.startsWith('sqlite_') && !infrastructureTables.includes(name));
  const problems: string[] = [];
  for (const table of tables) {
    const triggers = db
      .prepare<[string], Trigger>("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ?")
      .all(table);
    for (const required of requiredTriggers(table)) {
      const found = triggers.find((trigger) => trigger.name === required.name);
      const sql = found?.sql ?? '';
      if (!found || !required.pattern.test(sql) || /UPDATE\s+OF/i.test(sql) || !sql.includes('RAISE(ABORT')) {
        problems.push(`${table}: ${required.name}`);
      }
    }
  }
  return problems;
}

function unprotectedWithExtraMigration(files: Record<string, string>): string[] {
  const folder = mkdtempSync(join(tmpdir(), 'devos-test-'));
  folders.push(folder);
  const migrations = join(folder, 'migrations');
  mkdirSync(migrations);
  writeFileSync(join(migrations, '0001_empty.sql'), '');
  for (const [fileName, sql] of Object.entries(files)) writeFileSync(join(migrations, fileName), sql);
  const db = openTestDatabase(join(folder, 'db.sqlite'));
  try {
    applyMigrations(db, migrations);
    return findUnprotectedTables(db);
  } finally {
    db.close();
  }
}

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('every domain table refuses edits (FR-007)', () => {
  test('the real migrations leave no table unprotected', ({ tempDatabase }) => {
    expect(findUnprotectedTables(tempDatabase.db)).toEqual([]);
  });

  test('a table without triggers is reported by table and trigger', () => {
    expect(unprotectedWithExtraMigration({ '0002_engagement.sql': 'CREATE TABLE engagement (id TEXT);' })).toEqual([
      'engagement: engagement_no_update',
      'engagement: engagement_no_delete',
      'engagement: engagement_no_replace',
    ]);
  });

  test('a trigger that only guards some columns does not count', () => {
    const sql = [
      'CREATE TABLE engagement (id TEXT);',
      "CREATE TRIGGER engagement_no_update BEFORE UPDATE OF id ON engagement BEGIN SELECT RAISE(ABORT, 'x'); END;",
      "CREATE TRIGGER engagement_no_delete BEFORE DELETE ON engagement BEGIN SELECT RAISE(ABORT, 'x'); END;",
      "CREATE TRIGGER engagement_no_replace BEFORE INSERT ON engagement BEGIN SELECT RAISE(ABORT, 'x'); END;",
    ].join('\n');
    expect(unprotectedWithExtraMigration({ '0002_engagement.sql': sql })).toEqual(['engagement: engagement_no_update']);
  });
});

describe('event refuses edits (FR-006)', () => {
  test('a direct update, delete or replace throws and leaves the row unchanged', ({ eventStore }) => {
    const result = eventStore.store.append(
      write({ kind: 'engagement', id: 'eng-001' }, 0, 'k-refuse-1', [{ type: 'test_noted', data: { note: 'a' } }]),
    );
    if (result.status !== 'accepted') throw new Error('expected accepted');
    const seq = result.version;
    const before = eventStore.snapshot();
    const { db } = eventStore;
    const statements = [
      () => db.prepare("UPDATE event SET data = '{}' WHERE sequence = ?").run(seq),
      () => db.prepare('DELETE FROM event WHERE sequence = ?').run(seq),
      () =>
        db
          .prepare(
            "INSERT OR REPLACE INTO event (sequence, subject_kind, subject_id, event_type, data, stored_at, idempotency_key, write_fingerprint) VALUES (?, 'engagement', 'eng-001', 'test_noted', '{}', 'x', 'k', 'f')",
          )
          .run(seq),
    ];
    for (const run of statements) expect(run).toThrow('event is append-only');
    expect(eventStore.snapshot()).toEqual(before);
  });
});
