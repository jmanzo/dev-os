import { describe, expect, test } from 'vitest';
import type { ContactRow, EngagementRow } from '../../../src/core/crm/lookups.ts';
import { foldContact, foldEngagement } from '../../../src/core/crm/state.ts';
import type { StoredEvent } from '../../../src/core/events/event-store.ts';
import { initialWork, stepWork } from '../../../src/core/work/state.ts';
import type { WorkState } from '../../../src/core/work/state.ts';

const engagementRow: EngagementRow = {
  id: 'eng_3',
  created_by: 3,
  organization_id: 'org_1',
  name: 'Store rebuild',
  engagement_type: 'scoped',
  stage: 'identified',
  service_line: null,
  source: null,
  earlier_engagement_id: null,
  folder: '/tmp/devos-unit-store',
};
const contactRow: ContactRow = { id: 'con_2', created_by: 2, organization_id: 'org_1', name: 'Ana Example' };

let sequence = 10;
function event(type: string, data: Record<string, unknown>, extra: Partial<StoredEvent> = {}): StoredEvent {
  sequence += 1;
  return {
    sequence,
    subject: { kind: 'engagement', id: 'eng_3' },
    type,
    data,
    storedAt: `2026-11-20T10:00:${String(sequence).padStart(2, '0')}.000Z`,
    voids: null,
    voidedBy: null,
    ...extra,
  };
}

const fold = (events: StoredEvent[]): WorkState => events.reduce(stepWork, initialWork());

describe('tasks fold from their events', () => {
  test('task_added gives an open task; waitingSince follows waitingOn', () => {
    const plain = event('task_added', { title: 'Send the proposal' });
    const waiting = event('task_added', { title: 'Get the logo', dueDate: '2026-11-23', deadline: true, waitingOn: 'con_2' });
    expect(fold([plain, waiting]).tasks).toEqual([
      { taskId: `tsk_${String(plain.sequence)}`, sequence: plain.sequence, title: 'Send the proposal', dueDate: null, deadline: false, waitingOn: null, waitingSince: null, estimate: null, lastLogEntryAt: null, closedAt: null, status: 'open' },
      {
        taskId: `tsk_${String(waiting.sequence)}`,
        sequence: waiting.sequence,
        title: 'Get the logo',
        dueDate: '2026-11-23',
        deadline: true,
        waitingOn: 'con_2',
        waitingSince: waiting.storedAt,
        estimate: null,
        lastLogEntryAt: null,
        closedAt: null,
        status: 'open',
      },
    ]);
  });

  test('task_changed applies only the given fields; null clears; a new waitingOn resets waitingSince', () => {
    const added = event('task_added', { title: 'Send the proposal', dueDate: '2026-11-23', waitingOn: 'con_2' });
    const taskId = `tsk_${String(added.sequence)}`;
    const retitled = event('task_changed', { taskId, title: 'Send the revised proposal' });
    expect(fold([added, retitled]).tasks[0]).toMatchObject({ title: 'Send the revised proposal', dueDate: '2026-11-23', waitingOn: 'con_2', waitingSince: added.storedAt });
    const moved = event('task_changed', { taskId, waitingOn: 'con_5' });
    expect(fold([added, moved]).tasks[0]).toMatchObject({ waitingOn: 'con_5', waitingSince: moved.storedAt });
    const cleared = event('task_changed', { taskId, dueDate: null, waitingOn: null });
    expect(fold([added, cleared]).tasks[0]).toMatchObject({ dueDate: null, waitingOn: null, waitingSince: null });
  });

  test('task_closed and task_dropped set the status', () => {
    const a = event('task_added', { title: 'A' });
    const b = event('task_added', { title: 'B' });
    const close = event('task_closed', { taskId: `tsk_${String(a.sequence)}` });
    const tasks = fold([a, b, close, event('task_dropped', { taskId: `tsk_${String(b.sequence)}` })]).tasks;
    expect(tasks.map((task) => task.status)).toEqual(['closed', 'dropped']);
    expect(tasks.map((task) => task.closedAt)).toEqual([close.storedAt, null]);
  });
});

describe('notes, documents and log entries', () => {
  test('note_added adds to the notes in force and note_retired removes it', () => {
    const rule = event('note_added', { noteKind: 'rule', text: 'Facturas en USD.' });
    const access = event('note_added', { noteKind: 'access', text: 'The store admin is in the shared vault.' });
    const work = fold([rule, access, event('note_retired', { noteId: `nte_${String(rule.sequence)}` })]);
    expect(work.notesInForce).toEqual([{ noteId: `nte_${String(access.sequence)}`, noteKind: 'access', text: 'The store admin is in the shared vault.' }]);
  });

  test('document_added appends and a log entry with no task changes no task', () => {
    const document = event('document_added', { path: 'proposal.md', title: 'Proposal' });
    const work = fold([document, event('log_entry_added', { text: 'Envié la propuesta.' })]);
    expect(work.documents).toEqual([{ documentId: `doc_${String(document.sequence)}`, path: 'proposal.md', title: 'Proposal' }]);
    expect(work.tasks).toEqual([]);
  });

  test('document_changed replaces the title in place and leaves the other documents (spec 015)', () => {
    const first = event('document_added', { path: 'proposal.md', title: 'Proposal, not sent' });
    const second = event('document_added', { path: 'notes/summary.md', title: 'Summary' });
    const documentId = `doc_${String(first.sequence)}`;
    const work = fold([first, second, event('document_changed', { documentId, title: 'Proposal, sent' }), event('document_changed', { documentId, title: 'Proposal, accepted' })]);
    expect(work.documents).toEqual([
      { documentId, path: 'proposal.md', title: 'Proposal, accepted' },
      { documentId: `doc_${String(second.sequence)}`, path: 'notes/summary.md', title: 'Summary' },
    ]);
  });
});

describe('voids are skipped by the engagement fold', () => {
  test('a voided close leaves the task open and a voided retirement leaves the note in force', () => {
    const added = event('task_added', { title: 'A' });
    const note = event('note_added', { noteKind: 'decision', text: 'Phase 2 starts in January.' });
    const close = event('task_closed', { taskId: `tsk_${String(added.sequence)}` });
    const retire = event('note_retired', { noteId: `nte_${String(note.sequence)}` });
    const voidClose = event('event_voided', { reason: 'closed the wrong task' }, { voids: close.sequence });
    const voidRetire = event('event_voided', { reason: 'still in force' }, { voids: retire.sequence });
    close.voidedBy = voidClose.sequence;
    retire.voidedBy = voidRetire.sequence;
    const state = foldEngagement(engagementRow, [added, note, close, retire, voidClose, voidRetire]);
    expect(state.tasks.map((task) => task.status)).toEqual(['open']);
    expect(state.tasks[0]?.closedAt).toBeNull();
    expect(state.notesInForce).toHaveLength(1);
  });
});

describe('channels carry their last check and access hint', () => {
  const onContact = (type: string, data: Record<string, unknown>, extra: Partial<StoredEvent> = {}) =>
    event(type, data, { subject: { kind: 'contact', id: 'con_2' }, ...extra });

  test('channel_added, channel_checked, a voided check and access_hint_set', () => {
    const added = onContact('channel_added', { name: 'whatsapp', value: '+1 555 0101', accessHint: 'Business phone' });
    const channelId = `chn_${String(added.sequence)}`;
    const first = onContact('channel_checked', { channelId });
    const second = onContact('channel_checked', { channelId });
    const voided = onContact('event_voided', { reason: 'not checked' }, { voids: second.sequence });
    const secondVoided = { ...second, voidedBy: voided.sequence };
    const hint = onContact('access_hint_set', { channelId, accessHint: 'Personal phone' });
    expect(foldContact(contactRow, [added]).channels).toEqual([{ channelId, name: 'whatsapp', value: '+1 555 0101', accessHint: 'Business phone', lastChecked: null }]);
    expect(foldContact(contactRow, [added, first, second]).channels[0]?.lastChecked).toBe(second.storedAt);
    expect(foldContact(contactRow, [added, first, secondVoided, voided]).channels[0]?.lastChecked).toBe(first.storedAt);
    expect(foldContact(contactRow, [added, hint]).channels[0]).toMatchObject({ accessHint: 'Personal phone', value: '+1 555 0101' });
    const bare = onContact('channel_added', { name: 'email', value: 'ana@example.com' });
    expect(foldContact(contactRow, [bare]).channels[0]).toMatchObject({ accessHint: null, lastChecked: null });
  });
});

describe('the engagement folder', () => {
  test('comes from the row, then from the latest engagement_changed in effect', () => {
    expect(foldEngagement(engagementRow, []).folder).toBe('/tmp/devos-unit-store');
    const changed = event('engagement_changed', { folder: '/tmp/devos-unit-other' });
    expect(foldEngagement(engagementRow, [changed]).folder).toBe('/tmp/devos-unit-other');
    const voided = event('event_voided', { reason: 'wrong folder' }, { voids: changed.sequence });
    changed.voidedBy = voided.sequence;
    expect(foldEngagement(engagementRow, [changed, voided]).folder).toBe('/tmp/devos-unit-store');
  });
});

describe('the estimate, the sequence and the last log entry (R3)', () => {
  test('task_added carries the estimate, or null, and its sequence', () => {
    const withEstimate = event('task_added', { title: 'A', estimate: 30 });
    const without = event('task_added', { title: 'B' });
    const tasks = fold([withEstimate, without]).tasks;
    expect(tasks.map((task) => [task.sequence, task.estimate])).toEqual([
      [withEstimate.sequence, 30],
      [without.sequence, null],
    ]);
  });

  test('task_changed sets the estimate and null clears it', () => {
    const added = event('task_added', { title: 'A' });
    const taskId = `tsk_${String(added.sequence)}`;
    expect(fold([added, event('task_changed', { taskId, estimate: 45 })]).tasks[0]?.estimate).toBe(45);
    expect(fold([added, event('task_changed', { taskId, estimate: 45 }), event('task_changed', { taskId, estimate: null })]).tasks[0]?.estimate).toBeNull();
  });

  test('log entries are kept in order, and one naming a task moves its lastLogEntryAt forward', () => {
    const added = event('task_added', { title: 'A' });
    const taskId = `tsk_${String(added.sequence)}`;
    const first = event('log_entry_added', { text: 'Uno', taskId });
    const none = event('log_entry_added', { text: 'Sin tarea' });
    const second = event('log_entry_added', { text: 'Dos', taskId });
    const work = fold([added, first, none, second]);
    expect(work.logEntries).toEqual([
      { sequence: first.sequence, text: 'Uno', taskId, storedAt: first.storedAt },
      { sequence: none.sequence, text: 'Sin tarea', taskId: null, storedAt: none.storedAt },
      { sequence: second.sequence, text: 'Dos', taskId, storedAt: second.storedAt },
    ]);
    expect(work.tasks[0]?.lastLogEntryAt).toBe(second.storedAt);
    expect(fold([added, none]).tasks[0]?.lastLogEntryAt).toBeNull();
  });

  test('a voided log entry is in neither logEntries nor lastLogEntryAt', () => {
    const added = event('task_added', { title: 'A' });
    const taskId = `tsk_${String(added.sequence)}`;
    const entry = event('log_entry_added', { text: 'Uno', taskId });
    const voiding = event('event_voided', { reason: 'wrong' }, { voids: entry.sequence });
    const state = foldEngagement(engagementRow, [added, { ...entry, voidedBy: voiding.sequence }, voiding]);
    expect(state.logEntries).toEqual([]);
    expect(state.tasks[0]?.lastLogEntryAt).toBeNull();
  });
});
