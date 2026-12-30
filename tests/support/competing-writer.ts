import { parentPort, workerData } from 'node:worker_threads';
import { createEventStore } from '../../src/core/events/event-store.ts';
import { openDatabase } from '../../src/core/db/open-database.ts';
import { testEventTypes } from './event-test-types.ts';

const { dbPath, barrier } = workerData as { dbPath: string; barrier: SharedArrayBuffer };
const view = new Int32Array(barrier);
const db = openDatabase(dbPath);
const store = createEventStore({ db, registry: testEventTypes, logRejection: () => undefined });

parentPort?.on('message', (message: { round: number; version: number; key: string }) => {
  Atomics.add(view, 0, 1);
  Atomics.notify(view, 0);
  for (;;) {
    const seen = Atomics.load(view, 0);
    if (seen >= 2 * message.round) break;
    Atomics.wait(view, 0, seen, 100);
  }
  const result = store.append({
    subject: { kind: 'engagement', id: 'eng-race' },
    version: message.version,
    idempotencyKey: message.key,
    events: [{ type: 'test_noted', data: { note: message.key } }],
  });
  parentPort?.postMessage({
    status: result.status,
    reason: result.status === 'rejected' ? result.reason : null,
  });
});
