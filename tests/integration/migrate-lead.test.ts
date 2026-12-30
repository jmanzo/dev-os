import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { crmDomain } from '../../src/core/crm/index.ts';
import { applyMigrations } from '../../src/core/db/migrate.ts';
import { createEventStore, shippedEventTypes } from '../../src/core/events/index.ts';
import { idOf } from '../support/crm-store.ts';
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
];

function insertLead(id: string, createdBy: number, organizationId: string): void {
  db.prepare("INSERT INTO lead (id, created_by, organization_id, service_line, source) VALUES (?, ?, ?, 'cro', 'linkedin')").run(id, createdBy, organizationId);
}

describe('0008_lead.sql adds the lead table (R1)', () => {
  test('existing events are unchanged and the lead table is append-only', () => {
    for (const fileName of earlier) copyMigration(fileName);
    applyMigrations(db, migrations);
    const store = createEventStore({ db, registry: shippedEventTypes, logRejection: () => undefined, domain: crmDomain });
    const organization = idOf(store.append({ subject: { kind: 'organization' }, version: 0, idempotencyKey: 'k-ml-org', events: [{ type: 'organization_created', data: { name: 'Northwind Example Co' } }] }));
    const before = db.prepare('SELECT * FROM event ORDER BY sequence').all();

    copyMigration('0008_lead.sql');
    expect(applyMigrations(db, migrations)).toEqual([{ number: 8, name: 'lead' }]);
    expect(db.prepare('SELECT * FROM event ORDER BY sequence').all()).toEqual(before);

    const columns = db.prepare<[], { name: string; notnull: number }>('PRAGMA table_info(lead)').all();
    expect(columns.map((column) => column.name)).toEqual(['id', 'created_by', 'organization_id', 'service_line', 'source']);
    for (const name of ['service_line', 'source']) expect(columns.find((column) => column.name === name)?.notnull, name).toBe(1);
    const indexes = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'lead'").all() as { name: string }[]).map((entry) => entry.name);
    expect(indexes).toContain('lead_organization');

    insertLead('led_1', 1, organization);
    expect(() => db.prepare("UPDATE lead SET source = 'upwork'").run()).toThrow('lead is append-only');
    expect(() => db.prepare('DELETE FROM lead').run()).toThrow('lead is append-only');
    expect(() => { insertLead('led_1', 1, organization); }).toThrow('lead is append-only');
  });
});
