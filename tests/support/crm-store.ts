import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type Database from 'better-sqlite3';
import { crmDomain } from '../../src/core/crm/index.ts';
import { readSubject } from '../../src/core/crm/read.ts';
import type { ReadSubjectResult } from '../../src/core/crm/read.ts';
import { createEventStore, jsonLinesLog, shippedEventTypes } from '../../src/core/events/index.ts';
import type { AppendResult, EventStore, NewEvent, RejectionEntry, Subject } from '../../src/core/events/index.ts';
import { checkCloseHasLogEntry } from './close-has-log-entry.ts';
import { bogota, settableClock } from './clock.ts';
import type { SettableClock } from './clock.ts';
import { checkFoldAgreement } from './fold-agreement.ts';
import { test as base } from './temp-database.ts';

export const crmTables = ['event', 'organization', 'contact', 'engagement', 'engagement_contact', 'channel', 'task', 'note', 'document', 'lead'] as const;

export type CrmStore = {
  store: EventStore;
  db: Database.Database;
  logRejection: (entry: RejectionEntry) => void;
  logLines(): RejectionEntry[];
  snapshot(): Record<string, unknown[]>;
};

export function snapshotOf(db: Database.Database): Record<string, unknown[]> {
  return Object.fromEntries(crmTables.map((table) => [table, db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()]));
}

export type DailyStore = CrmStore & { clock: SettableClock };

function buildStore(tempDatabase: { db: Database.Database; path: string }, now?: () => Date): CrmStore {
  const { db, path } = tempDatabase;
  const logPath = join(dirname(path), 'rejections.log');
  const logRejection = jsonLinesLog(logPath);
  const store = createEventStore({ db, registry: shippedEventTypes, logRejection, domain: crmDomain, ...(now ? { now } : {}) });
  return {
    store,
    db,
    logRejection,
    logLines() {
      let text = '';
      try {
        text = readFileSync(logPath, 'utf8');
      } catch {
        return [];
      }
      return text
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => JSON.parse(line) as RejectionEntry);
    },
    snapshot: () => snapshotOf(db),
  };
}

function checkAgreement(db: Database.Database): void {
  const mismatches = checkFoldAgreement(db);
  if (mismatches.length > 0) throw new Error(`read state differs from the fold for ${mismatches.join(', ')}`);
  const lone = checkCloseHasLogEntry(db);
  if (lone.length > 0) throw new Error(`a close or drop has no log entry at ${lone.join(', ')}`);
}

export const test = base.extend<{ crmStore: CrmStore; dailyStore: DailyStore }>({
  crmStore: async ({ tempDatabase }, use) => {
    await use(buildStore(tempDatabase));
    checkAgreement(tempDatabase.db);
  },
  dailyStore: async ({ tempDatabase }, use) => {
    const clock = settableClock(bogota('2026-11-25'));
    await use({ ...buildStore(tempDatabase, clock.now), clock });
    checkAgreement(tempDatabase.db);
  },
});

export function idOf(result: AppendResult): string {
  if (result.status !== 'accepted') throw new Error(`expected accepted, got ${JSON.stringify(result)}`);
  const id = result.events[0]?.subject.id;
  if (id === undefined) throw new Error('no events');
  return id;
}

export function create(store: EventStore, kind: Subject['kind'], key: string, events: NewEvent[]): AppendResult {
  return store.append({ subject: { kind }, version: 0, idempotencyKey: key, events });
}

export function createOrganization(store: EventStore, name: string, key: string): AppendResult {
  return create(store, 'organization', key, [{ type: 'organization_created', data: { name } }]);
}

export function createContact(store: EventStore, organizationId: string, name: string, key: string): AppendResult {
  return create(store, 'contact', key, [{ type: 'contact_created', data: { organizationId, name } }]);
}

export function createEngagement(store: EventStore, data: Record<string, unknown>, key: string): AppendResult {
  return create(store, 'engagement', key, [{ type: 'engagement_created', data: { engagementType: 'scoped', ...data } }]);
}

export function appendTo(store: EventStore, subject: Subject, version: number, key: string, events: NewEvent[]): AppendResult {
  return store.append({ subject, version, idempotencyKey: key, events });
}

export function versionNow(store: EventStore, subject: Subject): number {
  return store.read(subject).version;
}

export function appendNow(store: EventStore, subject: Subject, key: string, events: NewEvent[]): AppendResult {
  return appendTo(store, subject, versionNow(store, subject), key, events);
}

export function readState(db: Database.Database, subject: Subject): Extract<ReadSubjectResult, { status: 'ok' }> {
  const result = readSubject(db, subject);
  if (result.status !== 'ok') throw new Error(`expected ok, got ${JSON.stringify(result)}`);
  return result;
}
