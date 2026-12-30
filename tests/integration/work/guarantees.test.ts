import { describe, expect } from 'vitest';
import type { Subject } from '../../../src/core/events/index.ts';
import { appendNow, versionNow } from '../../support/crm-store.ts';
import { currentVersions, intentCases, setUpCase } from '../../support/intent-cases.ts';
import type { VersionOf } from '../../support/intent-cases.ts';
import { acceptedAny as accepted, callIntent } from '../../support/intents.ts';
import { test } from '../../support/work-folder.ts';

const eventCount = (db: { prepare(sql: string): { get(): unknown } }) => (db.prepare('SELECT COUNT(*) AS count FROM event').get() as { count: number }).count;

describe.each(intentCases.map((entry) => [entry.name, entry] as const))('%s keeps the write guarantees (US3)', (name, entry) => {
  test('retry: the same key and content returns the first result, even after a later write (US3-2)', ({ crmStore, workFolder }) => {
    const ids = setUpCase(crmStore, workFolder);
    const input = entry.input(ids, currentVersions(crmStore), 'k-g-retry');
    const first = accepted(callIntent(crmStore, name, input));
    const count = eventCount(crmStore.db);
    expect(callIntent(crmStore, name, input)).toEqual(first);
    expect(eventCount(crmStore.db)).toBe(count);
    accepted(callIntent(crmStore, 'add_task', { engagementId: ids.engagement.id, version: versionNow(crmStore.store, ids.engagement), idempotencyKey: 'k-g-later', title: 'Later' }));
    const again = callIntent(crmStore, name, input);
    if (name === 'mark_channel_checked') expect(again).toMatchObject({ events: (first as { events: unknown[] }).events, versions: (first as { versions: unknown[] }).versions });
    else expect(again).toEqual(first);
  });

  test('stale: an old version gives the current state and writes nothing (US3-1)', ({ crmStore, workFolder }) => {
    const ids = setUpCase(crmStore, workFolder);
    const stale: VersionOf = (subject: Subject) => versionNow(crmStore.store, subject) - 1;
    const before = crmStore.snapshot();
    const result = callIntent(crmStore, name, entry.input(ids, stale, 'k-g-stale'));
    expect(result).toMatchObject({ status: 'rejected', reason: 'stale', version: versionNow(crmStore.store, entry.subject?.(ids) ?? (entry.engagementTool ? ids.engagement : ids.contact)), events: [{}] });
    expect(result).not.toHaveProperty('dayList');
    expect(result).not.toHaveProperty('unchecked');
    expect(crmStore.snapshot()).toEqual(before);
  });

  test('invalid: each invalid input gives its field and rule and writes nothing', ({ crmStore, workFolder }) => {
    const ids = setUpCase(crmStore, workFolder);
    const before = crmStore.snapshot();
    for (const { input, field, rule } of entry.invalidInputs(ids, currentVersions(crmStore), 'k-g-invalid')) {
      expect([JSON.stringify(input), callIntent(crmStore, name, input)]).toEqual([JSON.stringify(input), { status: 'rejected', reason: 'invalid', field, rule }]);
    }
    expect(crmStore.snapshot()).toEqual(before);
  });

  test.runIf(entry.limitInput !== undefined)('limit: text over its limit is too_long and writes nothing (US3-3)', ({ crmStore, workFolder }) => {
    const ids = setUpCase(crmStore, workFolder);
    const before = crmStore.snapshot();
    expect(callIntent(crmStore, name, entry.limitInput?.(ids, currentVersions(crmStore), 'k-g-limit'))).toMatchObject({
      status: 'rejected',
      reason: 'invalid',
      rule: expect.stringMatching(/^too_long: \d+$/) as unknown,
    });
    expect(crmStore.snapshot()).toEqual(before);
  });

  test('key conflict: the same key with other content', ({ crmStore, workFolder }) => {
    const ids = setUpCase(crmStore, workFolder);
    accepted(callIntent(crmStore, name, entry.input(ids, currentVersions(crmStore), 'k-g-conflict')));
    expect(callIntent(crmStore, name, entry.other(ids, currentVersions(crmStore), 'k-g-conflict'))).toEqual({ status: 'rejected', reason: 'key_conflict' });
  });

  test.runIf(entry.markedOwnTest !== true)('US3-5: rejected on an engagement created in error, accepted on a closed one', ({ crmStore, workFolder }) => {
    const ids = setUpCase(crmStore, workFolder);
    appendNow(crmStore.store, ids.engagement, 'k-g-close', [{ type: 'engagement_closed', data: { closeReason: 'completed' } }]);
    accepted(callIntent(crmStore, name, entry.input(ids, currentVersions(crmStore), 'k-g-closed')));
    const marked = setUpCase(crmStore, workFolder, 'k-case-2');
    const target = entry.engagementTool ? marked.engagement : marked.contact;
    if (!entry.engagementTool) appendNow(crmStore.store, marked.engagement, 'k-g-unlink', [{ type: 'contact_unlinked', data: { contactId: marked.contactId } }]);
    appendNow(crmStore.store, target, 'k-g-mark', [{ type: 'created_in_error', data: { reason: 'duplicate' } }]);
    const before = crmStore.snapshot();
    expect(callIntent(crmStore, name, entry.input(marked, currentVersions(crmStore), 'k-g-marked'))).toEqual({
      status: 'rejected',
      reason: 'invalid',
      field: entry.engagementTool ? 'engagementId' : 'checks[0].subject.id',
      rule: 'created_in_error',
    });
    expect(crmStore.snapshot()).toEqual(before);
  });
});

describe('rejections are logged once', () => {
  test('an input-shape rejection by the door, a store rejection by the core', ({ crmStore, workFolder }) => {
    const ids = setUpCase(crmStore, workFolder);
    const version = versionNow(crmStore.store, ids.engagement);
    callIntent(crmStore, 'add_task', { engagementId: ids.engagement.id, version, idempotencyKey: 'k-g-log-1', title: 'T', colour: 'red' });
    expect(crmStore.logLines().map((line) => line.detail)).toEqual(['colour: not_defined']);
    callIntent(crmStore, 'add_task', { engagementId: ids.engagement.id, version, idempotencyKey: 'k-g-log-2', title: '  ' });
    expect(crmStore.logLines().map((line) => line.detail)).toEqual(['colour: not_defined', 'events[0].data.title: empty']);
  });
});
