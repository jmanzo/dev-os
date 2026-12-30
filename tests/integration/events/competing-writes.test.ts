import { Worker } from 'node:worker_threads';
import { describe, expect } from 'vitest';
import { createEventStore } from '../../../src/core/events/event-store.ts';
import { testEventTypes } from '../../support/event-test-types.ts';
import { test } from '../../support/temp-database.ts';

type Reply = { status: string; reason: string | null };

function ask(worker: Worker, message: { round: number; version: number; key: string }): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const onMessage = (reply: Reply): void => {
      worker.off('error', reject);
      resolve(reply);
    };
    worker.once('message', onMessage);
    worker.once('error', reject);
    worker.postMessage(message);
  });
}

describe('two competing writes never both pass (SC-002, FR-011)', () => {
  test('100 rounds from two connections: exactly one is accepted per round', async ({ tempDatabase }) => {
    const store = createEventStore({
      db: tempDatabase.db,
      registry: testEventTypes,
      logRejection: () => undefined,
    });
    const subject = { kind: 'engagement' as const, id: 'eng-race' };
    const barrier = new SharedArrayBuffer(4);
    const url = new URL('../../support/competing-writer.ts', import.meta.url);
    const workers = [0, 1].map(() => new Worker(url, { workerData: { dbPath: tempDatabase.path, barrier } }));
    try {
      for (let round = 1; round <= 100; round += 1) {
        const seed = store.append({
          subject,
          version: store.read(subject).version,
          idempotencyKey: `k-seed-${String(round)}`,
          events: [{ type: 'test_noted', data: { note: 'seed' } }],
        });
        if (seed.status !== 'accepted') throw new Error('seed was not accepted');
        const before = store.read(subject).events.length;
        const replies = await Promise.all(
          workers.map((worker, index) =>
            ask(worker, { round, version: seed.version, key: `k-race-${String(round)}-${String(index)}` }),
          ),
        );
        const accepted = replies.filter((reply) => reply.status === 'accepted');
        const stale = replies.filter((reply) => reply.status === 'rejected' && reply.reason === 'stale');
        expect(accepted, `round ${String(round)}`).toHaveLength(1);
        expect(stale, `round ${String(round)}`).toHaveLength(1);
        expect(store.read(subject).events.length, `round ${String(round)}`).toBe(before + 1);
      }
    } finally {
      await Promise.all(workers.map((worker) => worker.terminate()));
    }
  });
});
