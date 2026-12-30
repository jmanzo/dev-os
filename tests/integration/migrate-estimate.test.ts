import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { crmDomain } from '../../src/core/crm/index.ts';
import { applyMigrations } from '../../src/core/db/migrate.ts';
import { createEventStore, shippedEventTypes } from '../../src/core/events/index.ts';
import { appendNow, idOf } from '../support/crm-store.ts';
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

describe('0006_task_estimate.sql adds the estimate to task (R5)', () => {
  test('existing rows keep their values and get a NULL estimate, and the check and triggers hold', () => {
    for (const fileName of ['0001_empty.sql', '0002_event.sql', '0003_crm.sql', '0004_work.sql', '0005_no_agent_kind.sql']) copyMigration(fileName);
    applyMigrations(db, migrations);
    const store = createEventStore({ db, registry: shippedEventTypes, logRejection: () => undefined, domain: crmDomain });
    const organization = idOf(store.append({ subject: { kind: 'organization' }, version: 0, idempotencyKey: 'k-me-org', events: [{ type: 'organization_created', data: { name: 'Northwind Example Co' } }] }));
    const engagement = idOf(
      store.append({ subject: { kind: 'engagement' }, version: 0, idempotencyKey: 'k-me-eng', events: [{ type: 'engagement_created', data: { organizationId: organization, name: 'Tienda Ejemplo', engagementType: 'scoped' } }] }),
    );
    const subject = { kind: 'engagement' as const, id: engagement };
    appendNow(store, subject, 'k-me-1', [{ type: 'task_added', data: { title: 'Enviar cotización revisada', dueDate: '2026-11-23', deadline: true } }]);
    appendNow(store, subject, 'k-me-2', [{ type: 'task_added', data: { title: 'Book the review' } }]);
    const before = db.prepare('SELECT * FROM task ORDER BY rowid').all() as Record<string, unknown>[];
    expect(before).toHaveLength(2);

    copyMigration('0006_task_estimate.sql');
    expect(applyMigrations(db, migrations)).toEqual([{ number: 6, name: 'task_estimate' }]);
    const after = db.prepare('SELECT * FROM task ORDER BY rowid').all() as Record<string, unknown>[];
    expect(after).toEqual(before.map((row) => ({ ...row, estimate: null })));

    const insert = (estimate: number | null, n: number) =>
      db
        .prepare('INSERT INTO task (id, created_by, engagement_id, title, deadline, estimate) VALUES (?, ?, ?, ?, 0, ?)')
        .run(`tsk_x${String(n)}`, 1000 + n, engagement, 't', estimate);
    expect(() => insert(4, 1)).toThrow(/CHECK/);
    expect(() => insert(481, 2)).toThrow(/CHECK/);
    db.pragma('foreign_keys = OFF');
    expect(() => insert(null, 3)).not.toThrow(/CHECK/);
    expect(() => insert(5, 4)).not.toThrow(/CHECK/);
    expect(() => insert(480, 5)).not.toThrow(/CHECK/);
    expect(() => db.prepare('UPDATE task SET title = title').run()).toThrow('task is append-only');
    expect(() => db.prepare('DELETE FROM task').run()).toThrow('task is append-only');
  });
});
