import { describe, expect, test } from 'vitest';
import { operations } from '../../../src/server/operations.ts';
import type { StoredEvent } from '../../../src/core/events/event-store.ts';
import {
  buildAddNote,
  buildAddTask,
  buildChangeDocument,
  buildChangeTask,
  buildCloseTask,
  buildDropTask,
  buildRetireNote,
  checkIntentShape,
  createdIds,
  mapRejectedField,
} from '../../../src/core/work/intents.ts';

const base = { engagementId: 'eng_4', version: 7, idempotencyKey: 'k-intents-1' };
const subject = { kind: 'engagement', id: 'eng_4' };

describe('the task builders build the write a host would send (R3)', () => {
  test('add_task carries only the given fields', () => {
    expect(buildAddTask({ ...base, title: 'Send the proposal' })).toEqual({
      ok: true,
      write: { subject, version: 7, idempotencyKey: 'k-intents-1', events: [{ type: 'task_added', data: { title: 'Send the proposal' } }] },
    });
    expect(buildAddTask({ ...base, title: 'T', dueDate: '2026-11-23', deadline: true, waitingOn: 'con_2' })).toMatchObject({
      write: { events: [{ type: 'task_added', data: { title: 'T', dueDate: '2026-11-23', deadline: true, waitingOn: 'con_2' } }] },
    });
  });

  test('change_task keeps null', () => {
    expect(buildChangeTask({ ...base, taskId: 'tsk_6', dueDate: null, waitingOn: null })).toMatchObject({
      write: { events: [{ type: 'task_changed', data: { taskId: 'tsk_6', dueDate: null, waitingOn: null } }] },
    });
  });

  test('close_task writes the close, the summary as its log entry, and the next task', () => {
    expect(buildCloseTask({ ...base, taskId: 'tsk_6', summary: 'Envié la propuesta.', nextTask: { title: 'Follow up', dueDate: '2026-11-24' } })).toMatchObject({
      write: {
        events: [
          { type: 'task_closed', data: { taskId: 'tsk_6' } },
          { type: 'log_entry_added', data: { text: 'Envié la propuesta.', taskId: 'tsk_6' } },
          { type: 'task_added', data: { title: 'Follow up', dueDate: '2026-11-24' } },
        ],
      },
    });
    const bare = buildCloseTask({ ...base, taskId: 'tsk_6', summary: 'Done.' });
    expect(bare.ok && bare.write.events).toHaveLength(2);
  });

  test('drop_task writes the drop and the reason as its log entry', () => {
    expect(buildDropTask({ ...base, taskId: 'tsk_6', reason: 'The client cancelled it.' })).toMatchObject({
      write: {
        events: [
          { type: 'task_dropped', data: { taskId: 'tsk_6' } },
          { type: 'log_entry_added', data: { text: 'The client cancelled it.', taskId: 'tsk_6' } },
        ],
      },
    });
  });

  test('a missing field is left out, so the core names it', () => {
    expect(buildCloseTask({ ...base, taskId: 'tsk_6' })).toMatchObject({ write: { events: [{}, { type: 'log_entry_added', data: { taskId: 'tsk_6' } }] } });
    const noId = buildAddTask({ version: 0, idempotencyKey: 'k', title: 'T' });
    expect(noId.ok && noId.write.subject).toEqual({ kind: 'engagement' });
  });
});

describe('rejected fields map back to the tool input', () => {
  const paths: Record<string, Record<string, string>> = {
    add_task: {
      'events[0].data.title': 'title',
      'events[0].data.dueDate': 'dueDate',
      'events[0].data.deadline': 'deadline',
      'events[0].data.waitingOn': 'waitingOn',
    },
    change_task: {
      'events[0].data.taskId': 'taskId',
      'events[0].data.title': 'title',
      'events[0].data.dueDate': 'dueDate',
      'events[0].data.deadline': 'deadline',
      'events[0].data.waitingOn': 'waitingOn',
    },
    close_task: {
      'events[0].data.taskId': 'taskId',
      'events[1].data.text': 'summary',
      'events[1].data.taskId': 'taskId',
      'events[2].data.title': 'nextTask.title',
      'events[2].data.dueDate': 'nextTask.dueDate',
      'events[2].data.deadline': 'nextTask.deadline',
      'events[2].data.waitingOn': 'nextTask.waitingOn',
    },
    drop_task: { 'events[0].data.taskId': 'taskId', 'events[1].data.text': 'reason', 'events[1].data.taskId': 'taskId' },
  };
  const shared = {
    'subject.id': 'engagementId',
    version: 'version',
    idempotencyKey: 'idempotencyKey',
    'events[0].data': 'input',
    'events[0]': 'taskId',
    'events[0].type': 'input',
    'events[1].type': 'input',
  };

  test.each(Object.entries(paths))('%s', (name, own) => {
    for (const [path, field] of Object.entries({ ...shared, ...own })) expect([path, mapRejectedField(name, path)]).toEqual([path, field]);
    expect(mapRejectedField(name, 'events[9].data.other')).toBe('input');
  });
});

describe('the document correction builder (spec 015)', () => {
  test('change_document builds one document_changed', () => {
    expect(buildChangeDocument({ ...base, documentId: 'doc_6', title: 'Proposal, sent' })).toEqual({
      ok: true,
      write: { subject, version: 7, idempotencyKey: 'k-intents-1', events: [{ type: 'document_changed', data: { documentId: 'doc_6', title: 'Proposal, sent' } }] },
    });
  });

  test('its rejected fields map to its inputs', () => {
    expect(mapRejectedField('change_document', 'events[0].data.documentId')).toBe('documentId');
    expect(mapRejectedField('change_document', 'events[0].data.title')).toBe('title');
  });
});

describe('the input shape is checked before any store call', () => {
  test('unknown keys, a nextTask that is not an object, and an input that is not an object', () => {
    expect(checkIntentShape('add_task', { ...base, title: 'T', colour: 'red' })).toEqual({ status: 'rejected', reason: 'invalid', field: 'colour', rule: 'not_defined' });
    expect(checkIntentShape('close_task', { ...base, taskId: 'tsk_6', summary: 'S', nextTask: 'tomorrow' })).toEqual({
      status: 'rejected',
      reason: 'invalid',
      field: 'nextTask',
      rule: 'not_object',
    });
    expect(checkIntentShape('close_task', { ...base, taskId: 'tsk_6', summary: 'S', nextTask: { title: 'T', colour: 'red' } })).toMatchObject({
      field: 'nextTask.colour',
      rule: 'not_defined',
    });
    expect(checkIntentShape('drop_task', [])).toEqual({ status: 'rejected', reason: 'invalid', field: 'input', rule: 'not_object' });
    expect(checkIntentShape('add_task', { ...base, title: 'T' })).toBeUndefined();
  });
});

describe('result shaping', () => {
  const stored = (sequence: number, type: string): StoredEvent => ({
    sequence,
    subject: { kind: 'engagement', id: 'eng_4' },
    type,
    data: {},
    storedAt: '2026-11-20T10:00:00.000Z',
    voids: null,
    voidedBy: null,
  });

  test('taskId is the tsk_ of the task_added event, or absent', () => {
    expect(createdIds([stored(9, 'task_closed'), stored(10, 'log_entry_added'), stored(11, 'task_added')])).toEqual({ taskId: 'tsk_11' });
    expect(createdIds([stored(9, 'task_closed'), stored(10, 'log_entry_added')])).toEqual({});
  });
});

describe('the note builders (US4)', () => {
  const lookup = (noteId: string) => (noteId === 'nte_5' ? 'access' : undefined);

  test('add_note builds one note_added', () => {
    expect(buildAddNote({ ...base, noteKind: 'rule', text: 'Facturas en USD.' })).toMatchObject({
      write: { events: [{ type: 'note_added', data: { noteKind: 'rule', text: 'Facturas en USD.' } }] },
    });
  });

  test('retire_note retires, and adds the replacement with the retired kind or the given one', () => {
    expect(buildRetireNote({ ...base, noteId: 'nte_5' }, lookup)).toMatchObject({ write: { events: [{ type: 'note_retired', data: { noteId: 'nte_5' } }] } });
    const replaced = buildRetireNote({ ...base, noteId: 'nte_5', replacement: 'New text.' }, lookup);
    expect(replaced).toMatchObject({ write: { events: [{ type: 'note_retired' }, { type: 'note_added', data: { noteKind: 'access', text: 'New text.' } }] } });
    expect(buildRetireNote({ ...base, noteId: 'nte_5', replacement: 'New text.', noteKind: 'decision' }, lookup)).toMatchObject({
      write: { events: [{}, { data: { noteKind: 'decision' } }] },
    });
    expect(buildRetireNote({ ...base, noteId: 'nte_5', noteKind: 'decision' }, lookup)).toEqual({
      ok: false,
      rejection: { status: 'rejected', reason: 'invalid', field: 'noteKind', rule: 'not_allowed' },
    });
  });

  test('field maps', () => {
    expect(mapRejectedField('add_note', 'events[0].data.noteKind')).toBe('noteKind');
    expect(mapRejectedField('add_note', 'events[0].data.text')).toBe('text');
    expect(mapRejectedField('retire_note', 'events[0].data.noteId')).toBe('noteId');
    expect(mapRejectedField('retire_note', 'events[1].data.text')).toBe('replacement');
    expect(mapRejectedField('retire_note', 'events[1].data.noteKind')).toBe('noteKind');
  });

  test('noteId is the nte_ of the note_added event', () => {
    expect(createdIds([{ sequence: 12, subject: { kind: 'engagement', id: 'eng_4' }, type: 'note_added', data: {}, storedAt: '', voids: null, voidedBy: null }])).toEqual({ noteId: 'nte_12' });
  });
});

describe('the estimate in the tool schemas (FR-009)', () => {
  const schemaOf = (name: string) => operations.find((operation) => operation.name === name)?.inputSchema as { properties: Record<string, { properties?: Record<string, unknown> } & Record<string, unknown>> };

  test('add_task and close_task.nextTask show an integer from 5 to 480, change_task also null', () => {
    expect(schemaOf('add_task').properties.estimate).toEqual({ type: 'integer', minimum: 5, maximum: 480 });
    expect(schemaOf('close_task').properties.nextTask?.properties?.estimate).toEqual({ type: 'integer', minimum: 5, maximum: 480 });
    expect(schemaOf('change_task').properties.estimate).toEqual({ type: ['integer', 'null'], minimum: 5, maximum: 480 });
  });

  test('the descriptions ask the host to propose the estimate', () => {
    for (const name of ['add_task', 'change_task', 'close_task']) {
      expect(operations.find((operation) => operation.name === name)?.description).toContain('Propose an estimate in minutes and let the owner confirm it.');
    }
  });
});
