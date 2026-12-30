import type { StoredEvent } from '../events/event-store.ts';
import type { NoteKind } from './enums.ts';

export type TaskStatus = 'open' | 'closed' | 'dropped';

export type TaskState = {
  taskId: string;
  sequence: number;
  title: string;
  dueDate: string | null;
  deadline: boolean;
  waitingOn: string | null;
  waitingSince: string | null;
  estimate: number | null;
  lastLogEntryAt: string | null;
  closedAt: string | null;
  status: TaskStatus;
};

export type NoteState = { noteId: string; noteKind: NoteKind; text: string };
export type DocumentState = { documentId: string; path: string; title: string };
export type LogEntryState = { sequence: number; text: string; taskId: string | null; storedAt: string };
export type WorkState = { tasks: TaskState[]; notesInForce: NoteState[]; documents: DocumentState[]; logEntries: LogEntryState[] };

type Data = Record<string, unknown>;

function textOf(data: Data, field: string): string | undefined {
  const value = data[field];
  return typeof value === 'string' ? value : undefined;
}

function idOf(prefix: string, sequence: number): string {
  return `${prefix}_${String(sequence)}`;
}

export function initialWork(): WorkState {
  return { tasks: [], notesInForce: [], documents: [], logEntries: [] };
}

function changeTask(task: TaskState, data: Data, storedAt: string): TaskState {
  const next = { ...task };
  if (typeof data.title === 'string') next.title = data.title;
  if (data.dueDate === null || typeof data.dueDate === 'string') next.dueDate = data.dueDate;
  if (typeof data.deadline === 'boolean') next.deadline = data.deadline;
  if (data.estimate === null || typeof data.estimate === 'number') next.estimate = data.estimate;
  if (data.waitingOn === null) {
    next.waitingOn = null;
    next.waitingSince = null;
  } else if (typeof data.waitingOn === 'string') {
    next.waitingOn = data.waitingOn;
    next.waitingSince = storedAt;
  }
  return next;
}

function withTask(work: WorkState, taskId: unknown, change: (task: TaskState) => TaskState): WorkState {
  return { ...work, tasks: work.tasks.map((task) => (task.taskId === taskId ? change(task) : task)) };
}

export function stepWork(work: WorkState, event: StoredEvent): WorkState {
  const { data } = event;
  switch (event.type) {
    case 'task_added': {
      const waitingOn = textOf(data, 'waitingOn') ?? null;
      const task: TaskState = {
        taskId: idOf('tsk', event.sequence),
        sequence: event.sequence,
        title: textOf(data, 'title') ?? '',
        dueDate: textOf(data, 'dueDate') ?? null,
        deadline: data.deadline === true,
        waitingOn,
        waitingSince: waitingOn === null ? null : event.storedAt,
        estimate: typeof data.estimate === 'number' ? data.estimate : null,
        lastLogEntryAt: null,
        closedAt: null,
        status: 'open',
      };
      return { ...work, tasks: [...work.tasks, task] };
    }
    case 'task_changed':
      return withTask(work, data.taskId, (task) => changeTask(task, data, event.storedAt));
    case 'task_closed':
      return withTask(work, data.taskId, (task) => ({ ...task, status: 'closed', closedAt: event.storedAt }));
    case 'task_dropped':
      return withTask(work, data.taskId, (task) => ({ ...task, status: 'dropped' }));
    case 'note_added': {
      const note: NoteState = { noteId: idOf('nte', event.sequence), noteKind: textOf(data, 'noteKind') as NoteKind, text: textOf(data, 'text') ?? '' };
      return { ...work, notesInForce: [...work.notesInForce, note] };
    }
    case 'note_retired':
      return { ...work, notesInForce: work.notesInForce.filter((note) => note.noteId !== data.noteId) };
    case 'document_added': {
      const document: DocumentState = { documentId: idOf('doc', event.sequence), path: textOf(data, 'path') ?? '', title: textOf(data, 'title') ?? '' };
      return { ...work, documents: [...work.documents, document] };
    }
    case 'document_changed': {
      const title = textOf(data, 'title');
      if (title === undefined) return work;
      return { ...work, documents: work.documents.map((document) => (document.documentId === data.documentId ? { ...document, title } : document)) };
    }
    case 'log_entry_added': {
      const taskId = textOf(data, 'taskId') ?? null;
      const entry: LogEntryState = { sequence: event.sequence, text: textOf(data, 'text') ?? '', taskId, storedAt: event.storedAt };
      const logged = { ...work, logEntries: [...work.logEntries, entry] };
      return taskId === null ? logged : withTask(logged, taskId, (task) => ({ ...task, lastLogEntryAt: event.storedAt }));
    }
    default:
      return work;
  }
}
