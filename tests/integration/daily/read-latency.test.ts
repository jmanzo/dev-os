import { describe, expect } from 'vitest';
import { appendNow, test, versionNow } from '../../support/crm-store.ts';
import { addContact, addEngagement, link, makeWorld, nextKey } from '../../support/daily-setup.ts';
import { callIntent } from '../../support/intents.ts';
import type { Subject } from '../../../src/core/events/index.ts';
import { timingOff } from '../../support/timing.ts';

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function timed(run: () => unknown, times: number): number {
  run();
  return median(Array.from({ length: times }, () => {
    const start = performance.now();
    run();
    return performance.now() - start;
  }));
}

describe('the daily reads stay fast (plan, Performance Goals; R16)', () => {
  test.skipIf(timingOff)('12 open engagements of 1,000 events each', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const engagements: Subject[] = [];
    const contacts: string[] = [];
    for (let n = 1; n <= 12; n += 1) {
      const engagement = addEngagement(world, `Cliente ${String(n)}`, { stage: 'active', channels: [{ name: 'slack', value: `#c${String(n)}` }] });
      for (let c = 1; c <= 2; c += 1) {
        const contactId = addContact(world, `Contacto ${String(n)}-${String(c)}`, [{ name: 'email', value: `c${String(n)}-${String(c)}@example.com` }]);
        link(world, engagement, contactId);
        contacts.push(contactId);
      }
      appendNow(dailyStore.store, engagement, nextKey(), Array.from({ length: 8 }, (_, index) => ({ type: 'task_added', data: { title: `Tarea ${String(index)}`, dueDate: index < 2 ? '2026-11-25' : '2026-12-05' } })));
      for (let batch = 0; dailyStore.store.read(engagement).events.length < 1000; batch += 1) {
        const count = Math.min(100, 1000 - dailyStore.store.read(engagement).events.length);
        appendNow(dailyStore.store, engagement, nextKey(), Array.from({ length: count }, (_, index) => ({ type: 'log_entry_added', data: { text: `Entrada ${String(batch)}-${String(index)}` } })));
      }
      engagements.push(engagement);
    }
    const standup = timed(() => callIntent(dailyStore, 'standup', {}), 5);
    const first = engagements[0];
    const brief = timed(() => callIntent(dailyStore, 'engagement_brief', { engagementId: first?.id ?? '' }), 10);
    let counter = 0;
    const mark = timed(() => {
      counter += 1;
      const subject = engagements[counter % 12];
      if (!subject) return;
      const channel = dailyStore.store.read(subject).events.find((event) => event.type === 'channel_added');
      callIntent(dailyStore, 'mark_channel_checked', {
        idempotencyKey: `k-lat-${String(counter)}`,
        checks: [{ subject, version: versionNow(dailyStore.store, subject), channelIds: [`chn_${String(channel?.sequence)}`] }],
      });
    }, 10);
    console.info(`standup ${standup.toFixed(1)} ms, brief ${brief.toFixed(1)} ms, mark_channel_checked ${mark.toFixed(1)} ms`);
    expect(contacts).toHaveLength(24);
    expect(standup).toBeLessThan(100);
    expect(brief).toBeLessThan(50);
    expect(mark).toBeLessThan(150);
  }, 60_000);
});
