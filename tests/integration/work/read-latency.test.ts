import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect } from 'vitest';
import { readSubject } from '../../../src/core/crm/read.ts';
import type { NewEvent, Subject } from '../../../src/core/events/index.ts';
import { appendNow, createEngagement, createOrganization, idOf, versionNow } from '../../support/crm-store.ts';
import { accepted, callIntent } from '../../support/intents.ts';
import { test } from '../../support/work-folder.ts';
import { timingOff } from '../../support/timing.ts';

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

const sequenceIds = (result: ReturnType<typeof appendNow>, prefix: string) => (result.status === 'accepted' ? result.events.map((event) => `${prefix}_${String(event.sequence)}`) : []);

describe('work reads and writes stay fast (plan, Performance Goals)', () => {
  test.skipIf(timingOff)('an engagement with 1,000 events, 50 tasks, 20 notes, 20 documents and 3 channels', ({ crmStore, workFolder }) => {
    const { store } = crmStore;
    for (let index = 0; index < 20; index += 1) writeFileSync(join(workFolder.folder, `doc-${String(index)}.md`), '# Doc\n');
    const org = idOf(createOrganization(store, 'Northwind Example Co', 'k-wlat-org'));
    const created = store.append({
      subject: { kind: 'contact' },
      version: 0,
      idempotencyKey: 'k-wlat-con',
      events: [
        { type: 'contact_created', data: { organizationId: org, name: 'Ana Example' } },
        { type: 'channel_added', data: { name: 'email', value: 'ana@example.com' } },
        { type: 'channel_added', data: { name: 'whatsapp', value: '+1 555 0101' } },
      ],
    });
    const contactId = idOf(created);
    const engagement: Subject = { kind: 'engagement', id: idOf(createEngagement(store, { organizationId: org, name: 'Store rebuild', folder: workFolder.folder }, 'k-wlat-eng')) };
    appendNow(store, engagement, 'k-wlat-setup', [
      { type: 'contact_linked', data: { contactId, engagementRole: 'client' } },
      { type: 'channel_added', data: { name: 'slack', value: 'northwind' } },
    ]);
    const tasks = sequenceIds(
      appendNow(store, engagement, 'k-wlat-tasks', Array.from({ length: 50 }, (_, index) => ({ type: 'task_added', data: { title: `Task ${String(index)}`, ...(index % 3 === 0 ? { waitingOn: contactId } : {}) } }))),
      'tsk',
    );
    const closes: NewEvent[] = tasks.slice(0, 25).flatMap((taskId) => [
      { type: 'task_closed', data: { taskId } },
      { type: 'log_entry_added', data: { text: 'Done.', taskId } },
    ]);
    appendNow(store, engagement, 'k-wlat-closes', closes);
    const notes = sequenceIds(appendNow(store, engagement, 'k-wlat-notes', Array.from({ length: 20 }, (_, index) => ({ type: 'note_added', data: { noteKind: 'rule', text: `Rule ${String(index)}` } }))), 'nte');
    appendNow(store, engagement, 'k-wlat-retire', notes.slice(0, 5).map((noteId) => ({ type: 'note_retired', data: { noteId } })));
    appendNow(store, engagement, 'k-wlat-docs', Array.from({ length: 20 }, (_, index) => ({ type: 'document_added', data: { path: `doc-${String(index)}.md`, title: `Doc ${String(index)}` } })));
    for (let batch = 0; store.read(engagement).events.length < 1000; batch += 1) {
      const count = Math.min(100, 1000 - store.read(engagement).events.length);
      appendNow(store, engagement, `k-wlat-log-${String(batch)}`, Array.from({ length: count }, (_, index) => ({ type: 'log_entry_added', data: { text: `Entry ${String(batch)}-${String(index)}` } })));
    }
    expect(store.read(engagement).events.length).toBeGreaterThanOrEqual(1000);
    readSubject(crmStore.db, engagement);
    const reads = Array.from({ length: 20 }, () => {
      const start = performance.now();
      readSubject(crmStore.db, engagement);
      return performance.now() - start;
    });
    const open = tasks.slice(25);
    const closesTimed = open.slice(0, 11).map((taskId, index) => {
      const start = performance.now();
      accepted(
        callIntent(crmStore, 'close_task', {
          engagementId: engagement.id,
          version: versionNow(store, engagement),
          idempotencyKey: `k-wlat-close-${String(index)}`,
          taskId,
          summary: 'Done.',
          nextTask: { title: `Next ${String(index)}`, dueDate: '2026-11-24' },
        }),
      );
      return performance.now() - start;
    });
    expect(median(reads)).toBeLessThan(50);
    expect(median(closesTimed)).toBeLessThan(50);
  });
});
