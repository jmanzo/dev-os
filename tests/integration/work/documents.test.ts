import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect } from 'vitest';
import type { Subject } from '../../../src/core/events/index.ts';
import { appendNow, createEngagement, createOrganization, idOf, readState, versionNow } from '../../support/crm-store.ts';
import type { CrmStore } from '../../support/crm-store.ts';
import { accepted, callIntent } from '../../support/intents.ts';
import { test } from '../../support/work-folder.ts';

const invalid = (field: string, rule: string) => ({ status: 'rejected', reason: 'invalid', field, rule });

function setUp(crmStore: CrmStore, folder?: string) {
  const { store } = crmStore;
  const organizationId = idOf(createOrganization(store, 'Northwind Example Co', 'k-docs-org'));
  const engagement: Subject = {
    kind: 'engagement',
    id: idOf(createEngagement(store, { organizationId, name: 'Store rebuild', ...(folder === undefined ? {} : { folder }) }, 'k-docs-eng')),
  };
  let counter = 0;
  const call = (input: Record<string, unknown>) => {
    counter += 1;
    return callIntent(crmStore, 'add_document', { engagementId: engagement.id, version: versionNow(store, engagement), idempotencyKey: `k-docs-${String(counter)}`, ...input });
  };
  const correct = (input: Record<string, unknown>) => {
    counter += 1;
    return callIntent(crmStore, 'change_document', { engagementId: engagement.id, version: versionNow(store, engagement), idempotencyKey: `k-docs-${String(counter)}`, ...input });
  };
  const register = (path: string, title: string) => (accepted(call({ path, title })) as { documentId?: string }).documentId ?? '';
  const documents = () => (readState(crmStore.db, engagement).state as { documents?: unknown }).documents;
  const voidEvent = (sequence: number | undefined) => {
    counter += 1;
    return appendNow(store, engagement, `k-docs-void-${String(counter)}`, [{ type: 'event_voided', data: { reason: 'mistake' }, voids: Number(sequence) }]);
  };
  const create = (data: Record<string, unknown>) => {
    counter += 1;
    return store.append({
      subject: { kind: 'engagement' },
      version: 0,
      idempotencyKey: `k-docs-create-${String(counter)}`,
      events: [{ type: 'engagement_created', data: { organizationId, name: 'Support', engagementType: 'ongoing', ...data } }],
    });
  };
  const change = (data: Record<string, unknown>) => {
    counter += 1;
    return appendNow(store, engagement, `k-docs-change-${String(counter)}`, [{ type: 'engagement_changed', data }]);
  };
  return { organizationId, engagement, call, correct, register, documents, voidEvent, create, change };
}

describe('the engagement folder (US6-1)', () => {
  test('set at creation and by a change, and read back', ({ crmStore, workFolder }) => {
    const { engagement, change } = setUp(crmStore, workFolder.folder);
    expect(readState(crmStore.db, engagement).state).toMatchObject({ folder: workFolder.folder });
    expect(change({ folder: join(workFolder.folder, 'drafts') })).toMatchObject({ status: 'accepted' });
    expect(readState(crmStore.db, engagement).state).toMatchObject({ folder: join(workFolder.folder, 'drafts') });
  });

  test('a relative path, a path that is not normalized and an empty value are refused', ({ crmStore, workFolder }) => {
    const { create, change } = setUp(crmStore, workFolder.folder);
    const before = crmStore.snapshot();
    for (const send of [create, change]) {
      expect(send({ folder: 'relative/dir' })).toEqual(invalid('events[0].data.folder', 'not_absolute'));
      expect(send({ folder: `${workFolder.folder}/./drafts` })).toEqual(invalid('events[0].data.folder', 'not_normalized'));
      expect(send({ folder: `${workFolder.folder}/` })).toEqual(invalid('events[0].data.folder', 'not_normalized'));
      expect(send({ folder: '' })).toEqual(invalid('events[0].data.folder', 'empty'));
    }
    expect(crmStore.snapshot()).toEqual(before);
  });

  test('a folder the server cannot see is accepted, because it lives on the Mac (FR-018)', ({ crmStore, workFolder }) => {
    const { change } = setUp(crmStore, workFolder.folder);
    expect(change({ folder: join(workFolder.folder, 'nope') })).toMatchObject({ status: 'accepted' });
    expect(change({ folder: join(workFolder.folder, 'proposal.md') })).toMatchObject({ status: 'accepted' });
  });
});

describe('register documents in the engagement folder (US6)', () => {
  test('US6-2: a file in the folder is registered with its path and title, never its content', ({ crmStore, workFolder }) => {
    const { engagement, call } = setUp(crmStore, workFolder.folder);
    const result = call({ path: 'proposal.md', title: 'Proposal' });
    expect(result).toMatchObject({ status: 'accepted', documentId: expect.stringMatching(/^doc_\d+$/) as unknown });
    const documentId = (result as { documentId: string }).documentId;
    expect(crmStore.db.prepare('SELECT * FROM document').all()).toEqual([
      { id: documentId, created_by: Number(documentId.slice(4)), engagement_id: engagement.id, path: 'proposal.md', title: 'Proposal' },
    ]);
    expect(readState(crmStore.db, engagement).state).toMatchObject({ documents: [{ documentId, path: 'proposal.md', title: 'Proposal' }] });
  });

  test('US6-3: an engagement with no folder is no_folder', ({ crmStore }) => {
    const { call } = setUp(crmStore);
    expect(call({ path: 'proposal.md', title: 'Proposal' })).toEqual(invalid('path', 'no_folder'));
  });

  test('US6-4: each path rule, with the store untouched', ({ crmStore, workFolder }) => {
    const { call } = setUp(crmStore, workFolder.folder);
    const before = crmStore.snapshot();
    const cases: [string, string][] = [
      [join(workFolder.folder, 'proposal.md'), 'absolute_path'],
      ['../x.md', 'parent_segment'],
      ['notes/../../x.md', 'parent_segment'],
      ['notes//x.md', 'not_normalized'],
      ['./x.md', 'not_normalized'],
    ];
    for (const [path, rule] of cases) expect([path, call({ path, title: 'Doc' })]).toEqual([path, invalid('path', rule)]);
    expect(crmStore.snapshot()).toEqual(before);
  });

  test('a file the server cannot see is accepted; check-paths on the Mac lists it (FR-018)', ({ crmStore, workFolder }) => {
    const { call } = setUp(crmStore, workFolder.folder);
    for (const path of ['missing.md', 'drafts', 'escape.md']) expect(call({ path, title: 'Doc' })).toMatchObject({ status: 'accepted' });
  });

  test('a deleted file stays listed, a changed folder leaves documents as they are, and a document cannot be voided', ({ crmStore, workFolder }) => {
    const { engagement, call, change } = setUp(crmStore, workFolder.folder);
    const documentId = (accepted(call({ path: 'notes/summary.md', title: 'Summary' })) as { documentId?: string }).documentId ?? '';
    rmSync(join(workFolder.folder, 'notes', 'summary.md'));
    change({ folder: join(workFolder.folder, 'drafts') });
    expect(readState(crmStore.db, engagement).state).toMatchObject({ documents: [{ documentId, path: 'notes/summary.md' }] });
    expect(appendNow(crmStore.store, engagement, 'k-docs-void', [{ type: 'event_voided', data: { reason: 'mistake' }, voids: Number(documentId.slice(4)) }])).toEqual(
      invalid('events[0].voids', 'creation_not_voidable'),
    );
  });
});

describe("correct a document's title (spec 015)", () => {
  test('US1-1: the correction is accepted as one event and gives a new version', ({ crmStore, workFolder }) => {
    const { engagement, correct, register } = setUp(crmStore, workFolder.folder);
    const documentId = register('proposal.md', 'Proposal, not sent');
    const before = versionNow(crmStore.store, engagement);
    const result = accepted(correct({ documentId, title: 'Proposal, sent' }));
    expect(result).toMatchObject({ version: before + 1, events: [{ type: 'document_changed', data: { documentId, title: 'Proposal, sent' } }] });
    expect(result.events).toHaveLength(1);
    expect(result).not.toHaveProperty('documentId');
  });

  test('US1-2 and US1-3: the latest title shows once, with the same ID and path, and the row stays as registered', ({ crmStore, workFolder }) => {
    const { correct, register, documents } = setUp(crmStore, workFolder.folder);
    const documentId = register('proposal.md', 'Proposal, not sent');
    accepted(correct({ documentId, title: 'Proposal, sent' }));
    expect(documents()).toEqual([{ documentId, path: 'proposal.md', title: 'Proposal, sent' }]);
    accepted(correct({ documentId, title: 'Proposal, accepted' }));
    expect(documents()).toEqual([{ documentId, path: 'proposal.md', title: 'Proposal, accepted' }]);
    expect(crmStore.db.prepare('SELECT id, title FROM document').all()).toEqual([{ id: documentId, title: 'Proposal, not sent' }]);
  });

  test('US1-4: the other documents and the order do not change', ({ crmStore, workFolder }) => {
    const { correct, register, documents } = setUp(crmStore, workFolder.folder);
    const first = register('proposal.md', 'Proposal');
    const second = register('notes/summary.md', 'Summary');
    accepted(correct({ documentId: first, title: 'Proposal, sent' }));
    expect(documents()).toEqual([
      { documentId: first, path: 'proposal.md', title: 'Proposal, sent' },
      { documentId: second, path: 'notes/summary.md', title: 'Summary' },
    ]);
  });

  test('US2-2: a document of another engagement is document_not_found, with the store untouched', ({ crmStore, workFolder }) => {
    const { organizationId, engagement, correct, register } = setUp(crmStore, workFolder.folder);
    register('proposal.md', 'Proposal');
    const other: Subject = {
      kind: 'engagement',
      id: idOf(createEngagement(crmStore.store, { organizationId, name: 'Support', folder: workFolder.folder }, 'k-docs-other')),
    };
    const added = appendNow(crmStore.store, other, 'k-docs-other-doc', [{ type: 'document_added', data: { path: 'proposal.md', title: 'Theirs' } }]);
    const documentId = `doc_${String(accepted(added).events[0]?.sequence)}`;
    const before = crmStore.snapshot();
    expect(correct({ documentId, title: 'Mine now' })).toEqual(invalid('documentId', 'document_not_found'));
    expect(appendNow(crmStore.store, engagement, 'k-docs-raw', [{ type: 'document_changed', data: { documentId, title: 'Mine now' } }])).toEqual(
      invalid('events[0].data.documentId', 'document_not_found'),
    );
    expect(crmStore.snapshot()).toEqual(before);
  });

  test('US3-1 and US3-2: the events keep every title, and voiding the correction brings back the registered one', ({ crmStore, workFolder }) => {
    const { engagement, correct, register, documents, voidEvent } = setUp(crmStore, workFolder.folder);
    const documentId = register('proposal.md', 'Proposal, not sent');
    const correction = accepted(correct({ documentId, title: 'Proposal, sent' })).events[0]?.sequence;
    const events = () => crmStore.store.read(engagement).events.filter((event) => event.type.startsWith('document_'));
    expect(events()).toMatchObject([
      { type: 'document_added', data: { path: 'proposal.md', title: 'Proposal, not sent' } },
      { type: 'document_changed', sequence: correction, data: { documentId, title: 'Proposal, sent' }, voidedBy: null },
    ]);
    const voided = accepted(voidEvent(correction));
    expect(documents()).toEqual([{ documentId, path: 'proposal.md', title: 'Proposal, not sent' }]);
    expect(events()[1]).toMatchObject({ data: { title: 'Proposal, sent' }, voidedBy: voided.events[0]?.sequence });
  });

  test('US3-3: a corrected document still cannot have its registration voided', ({ crmStore, workFolder }) => {
    const { correct, register, voidEvent } = setUp(crmStore, workFolder.folder);
    const documentId = register('proposal.md', 'Proposal');
    accepted(correct({ documentId, title: 'Proposal, sent' }));
    expect(voidEvent(Number(documentId.slice(4)))).toEqual(invalid('events[0].voids', 'creation_not_voidable'));
  });

  test.for([
    ['older', 0, 'Third'],
    ['newer', 1, 'Second'],
  ] as const)('of two corrections, voiding the %s one leaves the title of the other', ([, index, title], { crmStore, workFolder }) => {
    const { correct, register, documents, voidEvent } = setUp(crmStore, workFolder.folder);
    const documentId = register('proposal.md', 'First');
    const corrections = ['Second', 'Third'].map((next) => accepted(correct({ documentId, title: next })).events[0]?.sequence);
    accepted(voidEvent(corrections[index]));
    expect(documents()).toEqual([{ documentId, path: 'proposal.md', title }]);
  });

  test('the title is corrected after the file is deleted and the folder changes', ({ crmStore, workFolder }) => {
    const { correct, register, documents, change } = setUp(crmStore, workFolder.folder);
    const documentId = register('notes/summary.md', 'Summary');
    rmSync(join(workFolder.folder, 'notes', 'summary.md'));
    accepted(correct({ documentId, title: 'Summary, deleted file' }));
    expect(change({ folder: join(workFolder.folder, 'drafts') })).toMatchObject({ status: 'accepted' });
    accepted(correct({ documentId, title: 'Summary, old folder' }));
    expect(documents()).toEqual([{ documentId, path: 'notes/summary.md', title: 'Summary, old folder' }]);
  });

  test('two documents with the same path are corrected each by its own ID, and may have equal titles', ({ crmStore, workFolder }) => {
    const { correct, register, documents } = setUp(crmStore, workFolder.folder);
    const [first, second] = [register('proposal.md', 'One'), register('proposal.md', 'Two')];
    accepted(correct({ documentId: second, title: 'Three' }));
    expect(documents()).toMatchObject([{ documentId: first, title: 'One' }, { documentId: second, title: 'Three' }]);
    accepted(correct({ documentId: first, title: 'Three' }));
    expect(documents()).toMatchObject([{ documentId: first, title: 'Three' }, { documentId: second, title: 'Three' }]);
  });
});
