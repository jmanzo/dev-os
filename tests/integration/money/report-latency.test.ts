import { describe, expect } from 'vitest';
import type { NewEvent } from '../../../src/core/events/index.ts';
import { appendNow, appendTo, createEngagement, createOrganization, idOf, test } from '../../support/crm-store.ts';
import { callIntent } from '../../support/intents.ts';
import { timingOff } from '../../support/timing.ts';

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

const sources = ['upwork', 'referral', 'linkedin', 'ads'];

describe('acquisition_report stays fast (plan, Performance Goals)', () => {
  test.skipIf(timingOff)('60 engagements and about 1,000 events report in under 200 ms', ({ crmStore }) => {
    const { store } = crmStore;
    for (let index = 0; index < 60; index += 1) {
      const org = idOf(createOrganization(store, `Example Co ${String(index)}`, `k-rl-org-${String(index)}`));
      const source = sources[index % sources.length] ?? 'upwork';
      const engagement = { kind: 'engagement', id: idOf(createEngagement(store, { organizationId: org, name: 'Store', stage: index % 3 === 0 ? 'active' : 'contacted', source, confirmNewSource: true }, `k-rl-eng-${String(index)}`)) } as const;
      const events: NewEvent[] = [
        ...Array.from({ length: 4 }, (_, n) => ({ type: 'payment_added', data: { date: `2026-0${String(n + 1)}-15`, netCents: 10000 + n } })),
        ...Array.from({ length: 8 }, (_, n) => ({ type: 'task_added', data: { title: `Task ${String(n)}` } })),
      ];
      expect(appendNow(store, engagement, `k-rl-w-${String(index)}`, events)).toMatchObject({ status: 'accepted' });
    }
    for (const [index, source] of sources.entries()) {
      const spends: NewEvent[] = Array.from({ length: 40 }, (_, n) => ({ type: 'spend_added', data: { date: '2026-05-01', amountCents: 1499 + n, source, description: 'Connects', confirmNewSource: true } }));
      expect(appendTo(store, { kind: 'source', id: source }, 0, `k-rl-s-${String(index)}`, spends)).toMatchObject({ status: 'accepted' });
    }
    expect((crmStore.db.prepare('SELECT COUNT(*) AS count FROM event').get() as { count: number }).count).toBeGreaterThan(950);
    callIntent(crmStore, 'acquisition_report', {});
    const reads = Array.from({ length: 10 }, () => {
      const start = performance.now();
      expect(callIntent(crmStore, 'acquisition_report', {})).toMatchObject({ status: 'ok' });
      return performance.now() - start;
    });
    expect(median(reads)).toBeLessThan(200);
  });
});
