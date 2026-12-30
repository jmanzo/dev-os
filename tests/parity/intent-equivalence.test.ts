import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type Database from 'better-sqlite3';
import { describe, expect } from 'vitest';
import { crmDomain } from '../../src/core/crm/index.ts';
import { noteKindOf } from '../../src/core/crm/lookups.ts';
import { applyMigrations } from '../../src/core/db/migrate.ts';
import { createEventStore, shippedEventTypes } from '../../src/core/events/index.ts';
import { buildIntent } from '../../src/core/work/intents.ts';
import type { CrmStore } from '../support/crm-store.ts';
import { currentVersions, intentCases, setUpCase } from '../support/intent-cases.ts';
import { acceptedAny as accepted, callIntent } from '../support/intents.ts';
import { openTestDatabase } from '../support/temp-database.ts';
import { test } from '../support/work-folder.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));

function withFreshStore<T>(run: (store: CrmStore) => T): T {
  const folder = mkdtempSync(join(tmpdir(), 'devos-test-'));
  const db: Database.Database = openTestDatabase(join(folder, 'db.sqlite'));
  try {
    applyMigrations(db, join(root, 'migrations'));
    const logRejection = () => undefined;
    const store = createEventStore({ db, registry: shippedEventTypes, logRejection, domain: crmDomain });
    return run({ store, db, logRejection, logLines: () => [], snapshot: () => ({}) });
  } finally {
    db.close();
    rmSync(folder, { recursive: true, force: true });
  }
}

function storedRows(db: Database.Database, batch: boolean) {
  const keyed = batch ? '' : ', idempotency_key, write_fingerprint';
  return {
    event: db.prepare(`SELECT sequence, subject_kind, subject_id, event_type, data, voids${keyed} FROM event ORDER BY sequence`).all(),
    task: db.prepare('SELECT * FROM task ORDER BY id').all(),
    note: db.prepare('SELECT * FROM note ORDER BY id').all(),
    document: db.prepare('SELECT * FROM document ORDER BY id').all(),
  };
}

const singleWriteCases = intentCases.filter((entry) => entry.subject === undefined);

describe('an intent tool stores exactly what its append_events form stores (FR-022)', () => {
  test.for(singleWriteCases.map((entry) => [entry.name, entry] as const))('%s', ([name, entry], { workFolder }) => {
    const viaIntent = withFreshStore((crmStore) => {
      const ids = setUpCase(crmStore, workFolder);
      accepted(callIntent(crmStore, name, entry.input(ids, currentVersions(crmStore), 'k-eq-1')));
      return storedRows(crmStore.db, !entry.engagementTool);
    });
    const viaAppend = withFreshStore((crmStore) => {
      const ids = setUpCase(crmStore, workFolder);
      const built = buildIntent(name, entry.input(ids, currentVersions(crmStore), 'k-eq-1'), { noteKindOf: (noteId) => noteKindOf(crmStore.db, noteId) });
      if (!built.ok) throw new Error(`build refused: ${JSON.stringify(built.rejection)}`);
      if ('batch' in built) {
        for (const [index, write] of built.batch.writes.entries()) {
          expect(crmStore.store.append({ ...write, idempotencyKey: `${built.batch.idempotencyKey}-${String(index)}` })).toMatchObject({ status: 'accepted' });
        }
      } else {
        expect(crmStore.store.append(built.write)).toMatchObject({ status: 'accepted' });
      }
      return storedRows(crmStore.db, !entry.engagementTool);
    });
    expect(viaIntent.event.length).toBeGreaterThan(0);
    expect(viaAppend).toEqual(viaIntent);
  });

  test('every intent operation has a case', () => {
    expect(singleWriteCases.map((entry) => entry.name).sort()).toEqual(
      ['add_task', 'change_task', 'close_task', 'drop_task', 'add_note', 'retire_note', 'add_log_entry', 'add_document', 'change_document', 'mark_channel_checked', 'add_payment'].sort(),
    );
  });
});
