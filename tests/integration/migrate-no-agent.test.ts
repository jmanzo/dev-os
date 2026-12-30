import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { crmDomain } from '../../src/core/crm/index.ts';
import { applyMigrations } from '../../src/core/db/migrate.ts';
import { createEventStore, shippedEventTypes } from '../../src/core/events/index.ts';
import type { EventStore, NewEvent, Subject } from '../../src/core/events/index.ts';
import { loadFixtures } from '../support/crm-fixtures.ts';
import { appendNow, idOf } from '../support/crm-store.ts';
import { leadEventNames } from '../../src/core/lead/event-types.ts';
import { openTestDatabase } from '../support/temp-database.ts';
import { makeWorkFolder } from '../support/work-folder.ts';
import type { WorkFolder } from '../support/work-folder.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const domainTables = ['organization', 'contact', 'engagement', 'engagement_contact', 'channel', 'task', 'note', 'document'];
let folder = '';
let migrations = '';
let db: Database.Database;
let workFolder: WorkFolder;

function copyMigration(fileName: string): void {
  copyFileSync(join(root, 'migrations', fileName), join(migrations, fileName));
}

function snapshot(): Record<string, unknown[]> {
  return Object.fromEntries(['event', ...domainTables].map((table) => [table, db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()]));
}

const shippedAfter0005 = ['contract_date_set', 'spend_added', 'payment_added', 'document_changed', ...leadEventNames];

function writeEveryType(store: EventStore): void {
  const ids = loadFixtures(store, { withLinks: true });
  const id = (alias: string) => ids.get(alias) ?? '';
  const engagement: Subject = { kind: 'engagement', id: id('eng-northwind-store') };
  const contact: Subject = { kind: 'contact', id: id('contact-ana') };
  const organization: Subject = { kind: 'organization', id: id('org-northwind') };
  let counter = 0;
  const on = (subject: Subject, events: NewEvent[]) => {
    counter += 1;
    const result = appendNow(store, subject, `k-mna-${String(counter)}`, events);
    if (result.status !== 'accepted') throw new Error(JSON.stringify(result));
    return result;
  };
  const sequence = (result: ReturnType<typeof on>, index = 0) => result.events[index]?.sequence ?? 0;
  const other = idOf(store.append({ subject: { kind: 'contact' }, version: 0, idempotencyKey: 'k-mna-ben', events: [{ type: 'contact_created', data: { organizationId: organization.id, name: 'Ben Example' } }] }));
  on(organization, [{ type: 'organization_changed', data: { name: 'Northwind Example Co.' } }]);
  on(contact, [{ type: 'contact_changed', data: { name: 'Ana B. Example' } }]);
  const contactChannel = sequence(on(contact, [{ type: 'channel_added', data: { name: 'whatsapp', value: '+1 555 0105', accessHint: 'Business phone' } }]));
  on(contact, [{ type: 'channel_changed', data: { channelId: `chn_${String(contactChannel)}`, value: '+1 555 0106' } }]);
  on(contact, [{ type: 'channel_checked', data: { channelId: `chn_${String(contactChannel)}` } }]);
  on(contact, [{ type: 'access_hint_set', data: { channelId: `chn_${String(contactChannel)}`, accessHint: 'Personal phone' } }]);
  on(engagement, [{ type: 'engagement_changed', data: { folder: workFolder.folder } }]);
  on(engagement, [{ type: 'stage_changed', data: { stage: 'contacted' } }]);
  on(engagement, [{ type: 'contact_linked', data: { contactId: other, engagementRole: 'collaborator' } }]);
  on(engagement, [{ type: 'engagement_role_changed', data: { contactId: other, engagementRole: 'third_party' } }]);
  const main = sequence(on(engagement, [{ type: 'channel_added', data: { name: 'slack', value: 'northwind' } }]));
  on(engagement, [{ type: 'channel_retired', data: { channelId: `chn_${String(main)}` } }]);
  const task = sequence(on(engagement, [{ type: 'task_added', data: { title: 'Send the proposal', dueDate: '2026-11-23', deadline: true, waitingOn: other } }]));
  on(engagement, [{ type: 'task_changed', data: { taskId: `tsk_${String(task)}`, waitingOn: null } }]);
  const dropped = sequence(on(engagement, [{ type: 'task_added', data: { title: 'Book the review' } }]));
  on(engagement, [
    { type: 'task_dropped', data: { taskId: `tsk_${String(dropped)}` } },
    { type: 'log_entry_added', data: { text: 'Not needed.', taskId: `tsk_${String(dropped)}` } },
  ]);
  on(engagement, [
    { type: 'task_closed', data: { taskId: `tsk_${String(task)}` } },
    { type: 'log_entry_added', data: { text: 'Envié la propuesta.', taskId: `tsk_${String(task)}` } },
  ]);
  const note = sequence(on(engagement, [{ type: 'note_added', data: { noteKind: 'rule', text: 'Facturas en USD.' } }]));
  on(engagement, [{ type: 'note_retired', data: { noteId: `nte_${String(note)}` } }]);
  on(engagement, [{ type: 'document_added', data: { path: 'proposal.md', title: 'Proposal' } }]);
  const logged = sequence(on(engagement, [{ type: 'log_entry_added', data: { text: 'Llamada con Ana.' } }]));
  on(engagement, [{ type: 'event_voided', data: { reason: 'wrong engagement' }, voids: logged }]);
  on(engagement, [{ type: 'contact_unlinked', data: { contactId: other } }]);
  on(engagement, [{ type: 'engagement_closed', data: { closeReason: 'lost' } }]);
  on(engagement, [{ type: 'engagement_reopened', data: { stage: 'contacted' } }]);
  const spare = idOf(store.append({ subject: { kind: 'organization' }, version: 0, idempotencyKey: 'k-mna-spare', events: [{ type: 'organization_created', data: { name: 'Contoso Example Co' } }] }));
  on({ kind: 'organization', id: spare }, [{ type: 'created_in_error', data: { reason: 'duplicate' } }]);
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'devos-test-'));
  migrations = join(folder, 'migrations');
  mkdirSync(migrations);
  db = openTestDatabase(join(folder, 'db.sqlite'));
  workFolder = makeWorkFolder();
});

afterEach(() => {
  db.close();
  workFolder.cleanup();
  rmSync(folder, { recursive: true, force: true });
});

describe('0005_no_agent_kind.sql keeps every event (SC-005, US8)', () => {
  test('a database written through 0004 is migrated with every row, check and trigger intact', () => {
    for (const fileName of ['0001_empty.sql', '0002_event.sql', '0003_crm.sql', '0004_work.sql']) copyMigration(fileName);
    applyMigrations(db, migrations);
    writeEveryType(createEventStore({ db, registry: shippedEventTypes, logRejection: () => undefined, domain: crmDomain }));
    const types = new Set(db.prepare<[], { event_type: string }>('SELECT DISTINCT event_type FROM event').all().map((row) => row.event_type));
    expect(shippedEventTypes.map((type) => type.name).filter((name) => !types.has(name) && !name.startsWith('waiting_on_') && !shippedAfter0005.includes(name))).toEqual([]);
    const before = snapshot();

    copyMigration('0005_no_agent_kind.sql');
    expect(applyMigrations(db, migrations)).toEqual([{ number: 5, name: 'no_agent_kind' }]);
    expect(snapshot()).toEqual(before);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
    const names = (type: string) =>
      db.prepare<[string], { name: string }>("SELECT name FROM sqlite_master WHERE type = ? AND tbl_name = 'event' ORDER BY name").all(type).map((row) => row.name);
    expect(names('trigger')).toEqual(['event_no_delete', 'event_no_replace', 'event_no_update']);
    expect(names('index')).toEqual(['event_contact_organization', 'event_idempotency_key', 'event_subject', 'event_voids']);
    expect(() => db.prepare('UPDATE event SET data = data').run()).toThrow('event is append-only');
    expect(() => db.prepare('DELETE FROM event').run()).toThrow('event is append-only');
    expect(() =>
      db.prepare("INSERT OR REPLACE INTO event (sequence, subject_kind, subject_id, event_type, data, stored_at, idempotency_key, write_fingerprint) VALUES (1, 'contact', 'x', 'x', '{}', 'x', 'k', 'f')").run(),
    ).toThrow('event is append-only');
    expect(() =>
      db.prepare("INSERT INTO event (sequence, subject_kind, subject_id, event_type, data, stored_at, idempotency_key, write_fingerprint) VALUES (100000, 'agent', 'x', 'x', '{}', 'x', 'k', 'f')").run(),
    ).toThrow(/CHECK/);
    const store = createEventStore({ db, registry: shippedEventTypes, logRejection: () => undefined, domain: crmDomain });
    expect(
      store.append({ subject: { kind: 'organization' }, version: 0, idempotencyKey: 'k-mna-after', events: [{ type: 'organization_created', data: { name: 'Fabrikam Example Co' } }] }),
    ).toMatchObject({ status: 'accepted' });
  });
});
