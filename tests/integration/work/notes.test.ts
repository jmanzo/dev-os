import { describe, expect } from 'vitest';
import type { Subject } from '../../../src/core/events/index.ts';
import { appendNow, createEngagement, createOrganization, idOf, readState, test, versionNow } from '../../support/crm-store.ts';
import type { CrmStore } from '../../support/crm-store.ts';
import { accepted, callIntent } from '../../support/intents.ts';

const invalid = (field: string, rule: string) => ({ status: 'rejected', reason: 'invalid', field, rule });

function setUp(crmStore: CrmStore) {
  const { store } = crmStore;
  const organizationId = idOf(createOrganization(store, 'Northwind Example Co', 'k-notes-org'));
  const engagement: Subject = { kind: 'engagement', id: idOf(createEngagement(store, { organizationId, name: 'Store rebuild' }, 'k-notes-eng')) };
  let counter = 0;
  const call = (name: string, input: Record<string, unknown>) => {
    counter += 1;
    return callIntent(crmStore, name, { engagementId: engagement.id, version: versionNow(store, engagement), idempotencyKey: `k-notes-${String(counter)}`, ...input });
  };
  const addNote = (noteKind: string, text: string) => (accepted(call('add_note', { noteKind, text })) as { noteId?: string }).noteId ?? '';
  const notes = () => (readState(crmStore.db, engagement).state as { notesInForce: unknown[] }).notesInForce;
  return { engagement, call, addNote, notes };
}

describe('keep the notes in force (US4)', () => {
  test('US4-1: add_note returns its ID and the note is in force', ({ crmStore }) => {
    const { call, notes } = setUp(crmStore);
    const result = call('add_note', { noteKind: 'rule', text: 'Facturas en USD.' });
    expect(result).toMatchObject({ status: 'accepted', noteId: expect.stringMatching(/^nte_\d+$/) as unknown });
    expect(notes()).toEqual([{ noteId: (result as { noteId: string }).noteId, noteKind: 'rule', text: 'Facturas en USD.' }]);
  });

  test('US4-2: a retired note leaves the notes in force; its row and event stay', ({ crmStore }) => {
    const { engagement, call, addNote, notes } = setUp(crmStore);
    const noteId = addNote('rule', 'Facturas en USD.');
    const kept = addNote('access', 'The store admin is in the shared vault.');
    accepted(call('retire_note', { noteId }));
    expect(notes()).toEqual([{ noteId: kept, noteKind: 'access', text: 'The store admin is in the shared vault.' }]);
    expect(crmStore.db.prepare('SELECT id FROM note ORDER BY created_by').all()).toEqual([{ id: noteId }, { id: kept }]);
    expect(crmStore.store.read(engagement).events.some((event) => event.type === 'note_added' && `nte_${String(event.sequence)}` === noteId)).toBe(true);
  });

  test('US4-3: a replacement is written in the same write, with the retired kind or a new one', ({ crmStore }) => {
    const { call, addNote, notes } = setUp(crmStore);
    const noteId = addNote('rule', 'Facturas en USD.');
    const replaced = accepted(call('retire_note', { noteId, replacement: 'Facturas en USD, a 30 días.' }));
    expect(replaced.events.map((event) => event.type)).toEqual(['note_retired', 'note_added']);
    expect(replaced.events[1]?.data).toEqual({ noteKind: 'rule', text: 'Facturas en USD, a 30 días.' });
    const newId = (replaced as { noteId?: string }).noteId;
    expect(newId).toBe(`nte_${String(replaced.events[1]?.sequence)}`);
    const decided = accepted(call('retire_note', { noteId: newId, replacement: 'Phase 2 starts in January.', noteKind: 'decision' }));
    expect(decided.events[1]?.data).toEqual({ noteKind: 'decision', text: 'Phase 2 starts in January.' });
    expect(notes()).toEqual([{ noteId: (decided as { noteId?: string }).noteId, noteKind: 'decision', text: 'Phase 2 starts in January.' }]);
  });

  test('US4-4: retiring a retired or unknown note', ({ crmStore }) => {
    const { call, addNote } = setUp(crmStore);
    const noteId = addNote('rule', 'Facturas en USD.');
    accepted(call('retire_note', { noteId }));
    expect(call('retire_note', { noteId })).toEqual(invalid('noteId', 'already_retired'));
    expect(call('retire_note', { noteId: 'nte_999' })).toEqual(invalid('noteId', 'note_not_found'));
  });

  test('US4-5: an unknown kind, a kind without a replacement, and text over 280', ({ crmStore }) => {
    const { call, addNote } = setUp(crmStore);
    const before = crmStore.snapshot();
    expect(call('add_note', { noteKind: 'idea', text: 'T' })).toEqual(invalid('noteKind', 'one_of: rule, decision, contract, recurring, access'));
    expect(call('add_note', { noteKind: 'rule', text: 'a'.repeat(281) })).toEqual(invalid('text', 'too_long: 280'));
    expect(crmStore.snapshot()).toEqual(before);
    const noteId = addNote('rule', 'Facturas en USD.');
    expect(call('retire_note', { noteId, noteKind: 'decision' })).toEqual(invalid('noteKind', 'not_allowed'));
    expect(call('retire_note', { noteId, replacement: 'a'.repeat(281) })).toEqual(invalid('replacement', 'too_long: 280'));
  });

  test('a voided retirement puts the note back; a note cannot be voided', ({ crmStore }) => {
    const { engagement, call, addNote, notes } = setUp(crmStore);
    const noteId = addNote('rule', 'Facturas en USD.');
    const retired = accepted(call('retire_note', { noteId }));
    const voidOf = (sequence: number, key: string) => appendNow(crmStore.store, engagement, key, [{ type: 'event_voided', data: { reason: 'mistake' }, voids: sequence }]);
    expect(voidOf(retired.events[0]?.sequence ?? 0, 'k-notes-void-1')).toMatchObject({ status: 'accepted' });
    expect(notes()).toHaveLength(1);
    expect(voidOf(Number(noteId.slice(4)), 'k-notes-void-2')).toEqual(invalid('events[0].voids', 'creation_not_voidable'));
  });
});
