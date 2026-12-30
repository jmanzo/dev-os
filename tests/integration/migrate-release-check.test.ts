import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { crmDomain } from '../../src/core/crm/index.ts';
import { applyMigrations } from '../../src/core/db/migrate.ts';
import { createEventStore, shippedEventTypes } from '../../src/core/events/index.ts';
import { openTestDatabase } from '../support/temp-database.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
let folder = '';
let migrations = '';
let db: Database.Database;

function copyMigration(fileName: string): void {
  copyFileSync(join(root, 'migrations', fileName), join(migrations, fileName));
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'devos-test-'));
  migrations = join(folder, 'migrations');
  mkdirSync(migrations);
  db = openTestDatabase(join(folder, 'db.sqlite'));
});

afterEach(() => {
  db.close();
  rmSync(folder, { recursive: true, force: true });
});

const earlier = [
  '0001_empty.sql',
  '0002_event.sql',
  '0003_crm.sql',
  '0004_work.sql',
  '0005_no_agent_kind.sql',
  '0006_task_estimate.sql',
  '0007_source_subject.sql',
  '0008_lead.sql',
];

describe('0009_release_check.sql is empty and exists to prove a release (R12, SC-005)', () => {
  test('it is the last migration and holds no SQL', () => {
    const shipped = readdirSync(join(root, 'migrations')).filter((name) => name.endsWith('.sql')).sort();
    expect(shipped.at(-1)).toBe('0009_release_check.sql');
    expect(readFileSync(join(root, 'migrations', '0009_release_check.sql'), 'utf8')).toBe('');
  });

  test('a database at 0008 applies 0009, and its events are unchanged', () => {
    for (const fileName of earlier) copyMigration(fileName);
    applyMigrations(db, migrations);
    const store = createEventStore({ db, registry: shippedEventTypes, logRejection: () => undefined, domain: crmDomain });
    store.append({ subject: { kind: 'organization' }, version: 0, idempotencyKey: 'k-mrc-org', events: [{ type: 'organization_created', data: { name: 'Northwind Example Co' } }] });
    const before = db.prepare('SELECT * FROM event ORDER BY sequence').all();

    copyMigration('0009_release_check.sql');
    expect(applyMigrations(db, migrations)).toEqual([{ number: 9, name: 'release_check' }]);
    expect(db.prepare('SELECT * FROM event ORDER BY sequence').all()).toEqual(before);
    expect(before).toHaveLength(1);
  });
});
