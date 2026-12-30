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

const earlier = ['0001_empty.sql', '0002_event.sql', '0003_crm.sql', '0004_work.sql', '0005_no_agent_kind.sql', '0006_task_estimate.sql'];

function insertEvent(sequence: number, kind: string): void {
  db.prepare(
    "INSERT INTO event (sequence, subject_kind, subject_id, event_type, data, stored_at, idempotency_key, write_fingerprint, voids) VALUES (?, ?, 'upwork', 'spend_added', '{}', '2026-12-03T14:00:00.000Z', ?, 'f', NULL)",
  ).run(sequence, kind, `k-src-${String(sequence)}`);
}

describe('0007_source_subject.sql allows the subject kind source (R1)', () => {
  test('existing events are unchanged, source is allowed, agent is not, and the indexes and triggers hold', () => {
    for (const fileName of earlier) copyMigration(fileName);
    applyMigrations(db, migrations);
    const store = createEventStore({ db, registry: shippedEventTypes, logRejection: () => undefined, domain: crmDomain });
    const organization = idOf(store.append({ subject: { kind: 'organization' }, version: 0, idempotencyKey: 'k-ms-org', events: [{ type: 'organization_created', data: { name: 'Northwind Example Co' } }] }));
    store.append({ subject: { kind: 'engagement' }, version: 0, idempotencyKey: 'k-ms-eng', events: [{ type: 'engagement_created', data: { organizationId: organization, name: 'Tienda Ejemplo', engagementType: 'scoped' } }] });
    const before = db.prepare('SELECT * FROM event ORDER BY sequence').all();
    expect(before).toHaveLength(2);

    copyMigration('0007_source_subject.sql');
    expect(applyMigrations(db, migrations)).toEqual([{ number: 7, name: 'source_subject' }]);
    expect(db.prepare('SELECT * FROM event ORDER BY sequence').all()).toEqual(before);

    expect(() => { insertEvent(3, 'source'); }).not.toThrow();
    expect(() => { insertEvent(4, 'agent'); }).toThrow(/CHECK/);
    expect(() => db.prepare('UPDATE event SET data = data').run()).toThrow('event is append-only');
    expect(() => db.prepare('DELETE FROM event').run()).toThrow('event is append-only');

    const indexes = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'event'").all() as { name: string }[]).map((entry) => entry.name);
    for (const name of ['event_subject', 'event_idempotency_key', 'event_voids', 'event_contact_organization', 'event_acquisition']) {
      expect(indexes, name).toContain(name);
    }
  });
});
