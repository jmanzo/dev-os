import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createEventStore } from '../../src/core/events/event-store.ts';
import type { EventStore } from '../../src/core/events/event-store.ts';
import { jsonLinesLog } from '../../src/core/events/rejection-log.ts';
import { shippedEventTypes } from '../../src/core/events/shipped-event-types.ts';
import type { RejectionEntry } from '../../src/core/events/rejection-log.ts';
import type { Subject } from '../../src/core/events/subject.ts';
import type { NewEvent, Write } from '../../src/core/events/validate-write.ts';
import type Database from 'better-sqlite3';
import { testEventTypes } from './event-test-types.ts';
import { test as base } from './temp-database.ts';

export type EventStoreFixture = {
  store: EventStore;
  db: Database.Database;
  logPath: string;
  logLines(): RejectionEntry[];
  snapshot(): { rows: unknown[]; maxSequence: number };
};

export function write(subject: Subject, version: number, idempotencyKey: string, events: NewEvent[]): Write {
  return { subject, version, idempotencyKey, events };
}

export const test = base.extend<{ eventStore: EventStoreFixture }>({
  eventStore: async ({ tempDatabase }, use) => {
    const { db, path } = tempDatabase;
    const logPath = join(dirname(path), 'rejections.log');
    const store = createEventStore({
      db,
      registry: [...shippedEventTypes, ...testEventTypes],
      logRejection: jsonLinesLog(logPath),
    });
    await use({
      store,
      db,
      logPath,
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
      snapshot() {
        const rows = db.prepare('SELECT * FROM event ORDER BY sequence').all();
        const max = db.prepare<[], { max: number }>('SELECT COALESCE(MAX(sequence), 0) AS max FROM event').get();
        return { rows, maxSequence: max?.max ?? 0 };
      },
    });
  },
});
