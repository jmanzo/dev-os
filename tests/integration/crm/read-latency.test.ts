import { describe, expect } from 'vitest';
import { readSubject } from '../../../src/core/crm/read.ts';
import type { NewEvent } from '../../../src/core/events/index.ts';
import { appendNow, createContact, createEngagement, createOrganization, idOf, test } from '../../support/crm-store.ts';
import { timingOff } from '../../support/timing.ts';

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

describe('reads stay fast (SC-007)', () => {
  test.skipIf(timingOff)('an engagement with 20 contacts and 1,000 events reads in under 50 ms, and a write to it is accepted in under 50 ms', ({ crmStore }) => {
    const org = idOf(createOrganization(crmStore.store, 'Northwind Example Co', 'k-lat-org'));
    const engagement = { kind: 'engagement', id: idOf(createEngagement(crmStore.store, { organizationId: org, name: 'Store rebuild' }, 'k-lat-eng')) } as const;
    const links: NewEvent[] = Array.from({ length: 20 }, (_, index) => ({
      type: 'contact_linked',
      data: { contactId: idOf(createContact(crmStore.store, org, `Contact ${String(index)}`, `k-lat-con-${String(index)}`)), engagementRole: 'client' },
    }));
    appendNow(crmStore.store, engagement, 'k-lat-links', links);
    const stages = ['contacted', 'conversation'];
    for (let batch = 0; batch < 10; batch += 1) {
      const events: NewEvent[] = Array.from({ length: 100 }, (_, index) =>
        index % 2 === 0
          ? { type: 'stage_changed', data: { stage: stages[(index / 2) % 2] ?? 'contacted' } }
          : { type: 'engagement_changed', data: { name: `Store rebuild ${String(batch)}-${String(index)}` } },
      );
      expect(appendNow(crmStore.store, engagement, `k-lat-${String(batch)}`, events)).toMatchObject({ status: 'accepted' });
    }
    readSubject(crmStore.db, engagement);
    const reads = Array.from({ length: 20 }, () => {
      const start = performance.now();
      readSubject(crmStore.db, engagement);
      return performance.now() - start;
    });
    expect(median(reads)).toBeLessThan(50);
    const start = performance.now();
    expect(appendNow(crmStore.store, engagement, 'k-lat-write', [{ type: 'stage_changed', data: { stage: 'proposal' } }])).toMatchObject({ status: 'accepted' });
    expect(performance.now() - start).toBeLessThan(50);
  });
});
