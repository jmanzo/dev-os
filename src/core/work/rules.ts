import type { Context } from '../crm/rules.ts';
import type { Invalid } from '../events/domain.ts';
import type { NewEvent } from '../events/validate-write.ts';
import type { DocumentState, NoteState, TaskState } from './state.ts';
import { workEnums } from './enums.ts';
import { checkDocumentPath } from './paths.ts';

export type WorkView = {
  tasks: readonly TaskState[];
  notesInForce: readonly NoteState[];
  documents: readonly DocumentState[];
  folder: string | null;
  links: readonly { contactId: string }[];
  contactInError(contactId: string): boolean;
  noteOnEngagement(noteId: string): boolean;
};

export type WorkRule = 'task_not_found' | 'not_open' | 'empty_change' | 'no_change' | 'summary_required' | 'reason_required' | 'not_linked' | 'created_in_error' | 'document_not_found';

type Data = Record<string, unknown>;

function invalid(field: string, rule: string): Invalid {
  return { status: 'rejected', reason: 'invalid', field, rule };
}

function at(context: Context, field?: string): string {
  const base = `events[${String(context.index)}]`;
  return field === undefined ? `${base}.data` : `${base}.data.${field}`;
}

const taskFields = ['title', 'dueDate', 'deadline', 'waitingOn', 'estimate'] as const;

function openTask(view: WorkView, data: Data, context: Context): TaskState | Invalid {
  const task = view.tasks.find((candidate) => candidate.taskId === data.taskId);
  if (!task) return invalid(at(context, 'taskId'), 'task_not_found');
  return task.status === 'open' ? task : invalid(at(context, 'taskId'), 'not_open');
}

function checkWaitingOn(view: WorkView, data: Data, context: Context): Invalid | undefined {
  const contactId = data.waitingOn;
  if (typeof contactId !== 'string') return undefined;
  if (view.contactInError(contactId)) return invalid(at(context, 'waitingOn'), 'created_in_error');
  return view.links.some((link) => link.contactId === contactId) ? undefined : invalid(at(context, 'waitingOn'), 'not_linked');
}

function followedByLogEntry(data: Data, context: Context): boolean {
  const next: NewEvent | undefined = context.write.events[context.index + 1];
  return next?.type === 'log_entry_added' && next.data.taskId === data.taskId;
}

function checkChange(view: WorkView, data: Data, context: Context): Invalid | undefined {
  const current = openTask(view, data, context);
  if (isRejection(current)) return current;
  const given = taskFields.filter((field) => Object.hasOwn(data, field));
  if (given.length === 0) return invalid(at(context), 'empty_change');
  if (given.every((field) => current[field] === data[field])) return invalid(at(context), 'no_change');
  return checkWaitingOn(view, data, context);
}

function isRejection(value: TaskState | Invalid): value is Invalid {
  return 'reason' in value;
}

export function checkWork(view: WorkView, event: NewEvent, context: Context): Invalid | undefined {
  const { data } = event;
  switch (event.type) {
    case 'task_added':
      return checkWaitingOn(view, data, context);
    case 'task_changed':
      return checkChange(view, data, context);
    case 'task_closed':
    case 'task_dropped': {
      const task = openTask(view, data, context);
      if (isRejection(task)) return task;
      if (followedByLogEntry(data, context)) return undefined;
      return invalid(`events[${String(context.index)}]`, event.type === 'task_closed' ? 'summary_required' : 'reason_required');
    }
    case 'note_added': {
      const kinds: readonly string[] = workEnums.note_kind;
      return kinds.includes(data.noteKind as string) ? undefined : invalid(at(context, 'noteKind'), `one_of: ${kinds.join(', ')}`);
    }
    case 'note_retired': {
      if (view.notesInForce.some((note) => note.noteId === data.noteId)) return undefined;
      const known = typeof data.noteId === 'string' && view.noteOnEngagement(data.noteId);
      return invalid(at(context, 'noteId'), known ? 'already_retired' : 'note_not_found');
    }
    case 'document_added': {
      if (typeof data.path !== 'string') return undefined;
      if (view.folder === null) return invalid(at(context, 'path'), 'no_folder');
      const problem = checkDocumentPath(view.folder, data.path);
      return problem === undefined ? undefined : invalid(at(context, 'path'), problem);
    }
    case 'document_changed': {
      const document = view.documents.find((candidate) => candidate.documentId === data.documentId);
      if (!document) return invalid(at(context, 'documentId'), 'document_not_found');
      return document.title === data.title ? invalid(at(context, 'title'), 'no_change') : undefined;
    }
    case 'log_entry_added':
      if (data.taskId === undefined) return undefined;
      return view.tasks.some((task) => task.taskId === data.taskId) ? undefined : invalid(at(context, 'taskId'), 'task_not_found');
    default:
      return undefined;
  }
}
