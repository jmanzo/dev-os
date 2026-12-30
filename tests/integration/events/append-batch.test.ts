import { describe, expect } from 'vitest';
import type { Subject } from '../../../src/core/events/index.ts';
import { appendNow, createContact, createEngagement, createOrganization, idOf, test, versionNow } from '../../support/crm-store.ts';
import type { CrmStore } from '../../support/crm-store.ts';

function setUp(crmStore: CrmStore) {
  const { store } = crmStore;
  const organizationId = idOf(createOrganization(store, 'Northwind Example Co', 'k-batch-org'));
  const contact: Subject = { kind: 'contact', id: idOf(createContact(store, organizationId, 'Ana Example', 'k-batch-con')) };
  const engagement: Subject = { kind: 'engagement', id: idOf(createEngagement(store, { organizationId, name: 'Store rebuild' }, 'k-batch-eng')) };
  const rename = (subject: Subject, name: string, version = versionNow(store, subject)) => ({
    subject,
    version,
    events: [{ type: subject.kind === 'contact' ? 'contact_changed' : 'engagement_changed', data: { name } }],
  });
  return { contact, engagement, rename };
}

describe('appendBatch writes several subjects in one transaction (R4)', () => {
  test('both writes are stored, with each subject version', ({ crmStore }) => {
    const { contact, engagement, rename } = setUp(crmStore);
    const result = crmStore.store.appendBatch({ idempotencyKey: 'k-batch-1', writes: [rename(contact, 'Ana B. Example'), rename(engagement, 'Store rebuild 2')] });
    expect(result).toMatchObject({ status: 'accepted', events: [{ subject: contact }, { subject: engagement }] });
    expect(result.status === 'accepted' && 'versions' in result && result.versions).toEqual([
      { subject: contact, version: versionNow(crmStore.store, contact) },
      { subject: engagement, version: versionNow(crmStore.store, engagement) },
    ]);
  });

  test('a stale second write rejects the batch with its index and subject, and stores nothing', ({ crmStore }) => {
    const { contact, engagement, rename } = setUp(crmStore);
    const before = crmStore.snapshot();
    const result = crmStore.store.appendBatch({
      idempotencyKey: 'k-batch-2',
      writes: [rename(contact, 'Ana B. Example'), rename(engagement, 'Store rebuild 2', versionNow(crmStore.store, engagement) - 1)],
    });
    expect(result).toMatchObject({ status: 'rejected', reason: 'stale', version: versionNow(crmStore.store, engagement), more: false, index: 1, subject: engagement, events: [{}] });
    expect(crmStore.snapshot()).toEqual(before);
  });

  test('an invalid second write names writes[1] and stores nothing', ({ crmStore }) => {
    const { contact, engagement, rename } = setUp(crmStore);
    const before = crmStore.snapshot();
    expect(crmStore.store.appendBatch({ idempotencyKey: 'k-batch-3', writes: [rename(contact, 'Ana B. Example'), rename(engagement, ' ')] })).toEqual({
      status: 'rejected',
      reason: 'invalid',
      field: 'writes[1].events[0].data.name',
      rule: 'empty',
    });
    expect(crmStore.store.appendBatch({ idempotencyKey: 'k-batch-4', writes: [rename(contact, 'A'), { ...rename(engagement, 'B'), events: [] }] })).toEqual({
      status: 'rejected',
      reason: 'invalid',
      field: 'writes[1].events',
      rule: 'wrong_count',
    });
    expect(crmStore.snapshot()).toEqual(before);
  });

  test('the same subject twice is named_twice', ({ crmStore }) => {
    const { contact, rename } = setUp(crmStore);
    expect(crmStore.store.appendBatch({ idempotencyKey: 'k-batch-5', writes: [rename(contact, 'A'), rename(contact, 'B')] })).toEqual({
      status: 'rejected',
      reason: 'invalid',
      field: 'writes[1].subject',
      rule: 'named_twice',
    });
  });

  test('a retry returns the first result; other content or append with the key is key_conflict', ({ crmStore }) => {
    const { contact, engagement, rename } = setUp(crmStore);
    const input = { idempotencyKey: 'k-batch-6', writes: [rename(contact, 'Ana B. Example'), rename(engagement, 'Store rebuild 2')] };
    const first = crmStore.store.appendBatch(input);
    expect(crmStore.store.appendBatch(input)).toEqual(first);
    expect(crmStore.store.appendBatch({ ...input, writes: [rename(contact, 'Other')] })).toEqual({ status: 'rejected', reason: 'key_conflict' });
    expect(appendNow(crmStore.store, contact, 'k-batch-6', [{ type: 'contact_changed', data: { name: 'Other' } }])).toEqual({ status: 'rejected', reason: 'key_conflict' });
  });

  test('one rejection log line per rejected batch', ({ crmStore }) => {
    const { contact, engagement, rename } = setUp(crmStore);
    crmStore.store.appendBatch({ idempotencyKey: 'k-batch-7', writes: [rename(contact, 'A'), rename(engagement, ' ')] });
    crmStore.store.appendBatch({ idempotencyKey: 'k-batch-8', writes: [rename(contact, 'A'), rename(contact, 'B')] });
    expect(crmStore.logLines().map((line) => line.detail)).toEqual(['writes[1].events[0].data.name: empty', 'writes[1].subject: named_twice']);
  });
});
