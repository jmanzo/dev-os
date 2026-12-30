import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { describe, expect, test } from 'vitest';
import { timeZone } from '../../../src/server/config.ts';
import { operations, placeholderProcedures, runOperation } from '../../../src/server/operations.ts';
import { appendNow, test as storeTest } from '../../support/crm-store.ts';
import { addContact, addEngagement, link, makeWorld, nextKey } from '../../support/daily-setup.ts';
import { withOwner } from '../../support/doors.ts';
import type { DoorClient } from '../../support/doors.ts';
import { timingOff } from '../../support/timing.ts';

const subject = { kind: 'engagement', id: 'eng-budget' };

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

test.skipIf(timingOff)('with 10,000 events on one subject, the median request through each door is at most 100 ms (SC-005)', async () => {
  await withOwner(async ({ http, mcp }) => {
    let version = 0;
    for (let batch = 0; batch < 100; batch += 1) {
      const result = await http.call('append_events', {
        subject,
        version,
        idempotencyKey: `k-lat-seed-${String(batch)}`,
        events: Array.from({ length: 100 }, (_, n) => ({
          type: 'test_noted',
          data: { note: `evento ${String(batch * 100 + n)}` },
        })),
      });
      if (result.status !== 'accepted' || !('version' in result)) throw new Error(JSON.stringify(result));
      version = result.version;
    }
    for (const client of [http, mcp] as DoorClient[]) {
      const appends: number[] = [];
      const reads: number[] = [];
      for (let n = 0; n < 50; n += 1) {
        const started = performance.now();
        const result = await client.call('append_events', {
          subject,
          version,
          idempotencyKey: `k-lat-${client.door}-${String(n)}`,
          events: [{ type: 'test_noted', data: { note: `nuevo ${String(n)}` } }],
        });
        appends.push(performance.now() - started);
        if (result.status !== 'accepted' || !('version' in result)) throw new Error(JSON.stringify(result));
        version = result.version;
      }
      for (let n = 0; n < 50; n += 1) {
        const started = performance.now();
        const result = await client.call('read_events', { subject, after: version - 10 });
        reads.push(performance.now() - started);
        expect(result.status).toBe('ok');
      }
      console.log(`${client.door}: median append ${median(appends).toFixed(1)} ms, median read ${median(reads).toFixed(1)} ms`);
      expect(median(appends)).toBeLessThanOrEqual(100);
      expect(median(reads)).toBeLessThanOrEqual(100);
    }
  });
}, 120_000);

describe('the first standup of a day takes its backup and stays fast (spec 007 R14)', () => {
  storeTest.skipIf(timingOff)('12 open engagements of 1,000 events each: the first read under 300 ms, later reads at a 100 ms median', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    for (let n = 1; n <= 12; n += 1) {
      const engagement = addEngagement(world, `Cliente ${String(n)}`, { stage: 'active', channels: [{ name: 'slack', value: `#c${String(n)}` }] });
      const contactId = addContact(world, `Contacto ${String(n)}`, [{ name: 'email', value: `c${String(n)}@example.com` }]);
      link(world, engagement, contactId);
      appendNow(dailyStore.store, engagement, nextKey(), Array.from({ length: 8 }, (_, index) => ({ type: 'task_added', data: { title: `Tarea ${String(index)}`, dueDate: index < 2 ? '2026-11-25' : '2026-12-05' } })));
      for (let batch = 0; dailyStore.store.read(engagement).events.length < 1000; batch += 1) {
        const count = Math.min(100, 1000 - dailyStore.store.read(engagement).events.length);
        appendNow(dailyStore.store, engagement, nextKey(), Array.from({ length: count }, (_, index) => ({ type: 'log_entry_added', data: { text: `Entrada ${String(batch)}-${String(index)}` } })));
      }
    }
    const backupDir = join(mkdtempSync(join(tmpdir(), 'devos-test-')), 'backups');
    try {
      const context = {
        core: { store: dailyStore.store, db: dailyStore.db, now: dailyStore.clock.now, timeZone, procedures: placeholderProcedures, backupDir },
        operations,
        logRejection: dailyStore.logRejection,
      };
      const started = performance.now();
      const first = runOperation(context, 'standup', {});
      const firstMs = performance.now() - started;
      expect(first.status).toBe('ok');
      expect(readdirSync(backupDir)).toHaveLength(1);
      const later = Array.from({ length: 9 }, () => {
        const at = performance.now();
        runOperation(context, 'standup', {});
        return performance.now() - at;
      });
      console.info(`first standup with backup ${firstMs.toFixed(1)} ms, later median ${median(later).toFixed(1)} ms`);
      expect(firstMs).toBeLessThan(300);
      expect(median(later)).toBeLessThanOrEqual(100);
    } finally {
      rmSync(dirname(backupDir), { recursive: true, force: true });
    }
  }, 60_000);
});
