import { describe, expect } from 'vitest';
import type { NewEvent, Subject } from '../../../src/core/events/index.ts';
import { sourceSlug } from '../../../src/core/money/source.ts';
import { clearableFields, textLimits } from '../../../src/core/work/limits.ts';
import { appendNow, createContact, createEngagement, createOrganization, idOf } from '../../support/crm-store.ts';
import type { CrmStore } from '../../support/crm-store.ts';
import { test } from '../../support/work-folder.ts';
import type { WorkFolder } from '../../support/work-folder.ts';

type Setup = { organizationId: string; contact: Subject; engagement: Subject; taskId: string; channelId: string; documentId: string };
type Entry = { type: string; field: string; limit: number };

const entries: Entry[] = Object.entries(textLimits).flatMap(([type, fields]) => Object.entries(fields).map(([field, limit]) => ({ type, field, limit })));

function setUp(crmStore: CrmStore, workFolder: WorkFolder): Setup {
  const { store } = crmStore;
  const organizationId = idOf(createOrganization(store, 'Northwind Example Co', 'k-limits-org'));
  const contactId = idOf(createContact(store, organizationId, 'Ana Example', 'k-limits-con'));
  const engagement: Subject = {
    kind: 'engagement',
    id: idOf(createEngagement(store, { organizationId, name: 'Store rebuild', folder: workFolder.folder }, 'k-limits-eng')),
  };
  const linked = appendNow(store, engagement, 'k-limits-link', [
    { type: 'contact_linked', data: { contactId, engagementRole: 'client' } },
    { type: 'channel_added', data: { name: 'email', value: 'team@example.com' } },
    { type: 'task_added', data: { title: 'Send the proposal' } },
    { type: 'document_added', data: { path: 'proposal.md', title: 'Proposal' } },
  ]);
  if (linked.status !== 'accepted') throw new Error(JSON.stringify(linked));
  const [, channel, task, document] = linked.events;
  return {
    organizationId,
    contact: { kind: 'contact', id: contactId },
    engagement,
    channelId: `chn_${String(channel?.sequence)}`,
    taskId: `tsk_${String(task?.sequence)}`,
    documentId: `doc_${String(document?.sequence)}`,
  };
}

function atLimit(entry: Entry, workFolder: WorkFolder): string {
  if (entry.type === 'document_added' && entry.field === 'path') return workFolder.deepFile(entry.limit);
  if (entry.field === 'folder') return workFolder.deepFolder(entry.limit);
  if (entry.type === 'website_set') return `acme.example/${'a'.repeat(entry.limit - 13)}`;
  return 'a'.repeat(entry.limit);
}

function write(entry: Entry, value: string, setup: Setup, crmStore: CrmStore, key: string) {
  const { store } = crmStore;
  const data: Record<string, Record<string, unknown>> = {
    note_added: { noteKind: 'rule', text: value },
    log_entry_added: { text: value },
    task_added: { title: value },
    task_changed: { taskId: setup.taskId, title: value },
    document_added: entry.field === 'path' ? { path: value, title: 'Deep file' } : { path: 'proposal.md', title: value },
    document_changed: { documentId: setup.documentId, title: value },
    channel_added: { name: 'phone', value: '+1 555 0100', accessHint: value },
    access_hint_set: { channelId: setup.channelId, accessHint: value },
    engagement_changed: { folder: value },
  };
  if (entry.type === 'engagement_created') {
    return store.append({
      subject: { kind: 'engagement' },
      version: 0,
      idempotencyKey: key,
      events: [{ type: 'engagement_created', data: { organizationId: setup.organizationId, name: 'Support', engagementType: 'ongoing', folder: value } }],
    });
  }
  if (entry.type === 'spend_added') {
    const source = entry.field === 'source' ? value : 'upwork';
    const description = entry.field === 'description' ? value : '80 connects';
    const subject: Subject = { kind: 'source', id: sourceSlug(source) || 'blank' };
    return appendNow(store, subject, key, [{ type: 'spend_added', data: { date: '2026-11-02', amountCents: 1499, source, description, confirmNewSource: true } }]);
  }
  if (entry.type === 'website_set') {
    const website = key === 'k-limits-at' ? value : value.replace('acme.example', 'acme-2.example');
    return appendNow(store, { kind: 'organization', id: setup.organizationId }, key, [{ type: 'website_set', data: { website } }]);
  }
  const event: NewEvent = { type: entry.type, data: data[entry.type] ?? {} };
  return appendNow(store, entry.type === 'channel_added' ? setup.contact : setup.engagement, key, [event]);
}

const rejected = (field: string, rule: string) => ({ status: 'rejected', reason: 'invalid', field, rule });

describe('a write over a length limit is rejected (non-negotiable; US3-3, US3-4)', () => {
  test.for(entries)('$type $field at $limit', (entry, { crmStore, workFolder }) => {
    const setup = setUp(crmStore, workFolder);
    const value = atLimit(entry, workFolder);
    expect(Array.from(value)).toHaveLength(entry.limit);
    expect(write(entry, value, setup, crmStore, 'k-limits-at')).toMatchObject({ status: 'accepted' });
    const before = crmStore.snapshot();
    expect(write(entry, `${value}x`, setup, crmStore, 'k-limits-over')).toEqual(rejected(`events[0].data.${entry.field}`, `too_long: ${String(entry.limit)}`));
    if (clearableFields[entry.type]?.includes(entry.field) !== true) {
      expect(write(entry, '   ', setup, crmStore, 'k-limits-empty')).toEqual(rejected(`events[0].data.${entry.field}`, 'empty'));
    }
    expect(crmStore.snapshot()).toEqual(before);
  });

  test('280 decomposed accented letters are accepted and stored as NFC', ({ crmStore, workFolder }) => {
    const setup = setUp(crmStore, workFolder);
    const result = appendNow(crmStore.store, setup.engagement, 'k-limits-nfc', [{ type: 'note_added', data: { noteKind: 'rule', text: 'á'.repeat(280) } }]);
    expect(result).toMatchObject({ status: 'accepted', events: [{ data: { text: 'á'.repeat(280) } }] });
    expect(crmStore.db.prepare('SELECT text FROM note').get()).toEqual({ text: 'á'.repeat(280) });
  });

  test('279 letters and an emoji are accepted', ({ crmStore, workFolder }) => {
    const setup = setUp(crmStore, workFolder);
    const text = `${'a'.repeat(279)}🥐`;
    expect(appendNow(crmStore.store, setup.engagement, 'k-limits-emoji', [{ type: 'note_added', data: { noteKind: 'rule', text } }])).toMatchObject({
      status: 'accepted',
      events: [{ data: { text } }],
    });
  });

  test('surrounding spaces are trimmed before storing', ({ crmStore, workFolder }) => {
    const setup = setUp(crmStore, workFolder);
    expect(
      appendNow(crmStore.store, setup.engagement, 'k-limits-trim', [{ type: 'note_added', data: { noteKind: 'rule', text: '  Facturas en USD.  ' } }]),
    ).toMatchObject({ status: 'accepted', events: [{ data: { text: 'Facturas en USD.' } }] });
  });
});
