import type Database from 'better-sqlite3';
import { perDatabase } from '../db/per-database.ts';
import type { StoredEvent } from '../events/event-store.ts';

const prefixes = { task: 'tsk', note: 'nte', document: 'doc' } as const;

function idFor(table: keyof typeof prefixes, sequence: number): string {
  return `${prefixes[table]}_${String(sequence)}`;
}

function text(data: Record<string, unknown>, field: string): string {
  const value = data[field];
  return typeof value === 'string' ? value : '';
}

function optionalText(data: Record<string, unknown>, field: string): string | null {
  const value = data[field];
  return typeof value === 'string' ? value : null;
}

function prepare(db: Database.Database) {
  let withEstimate: Database.Statement<[string, number, string, string, string | null, number, string | null, number]> | undefined;
  return {
    taskWithEstimate: () =>
      (withEstimate ??= db.prepare<[string, number, string, string, string | null, number, string | null, number]>(
        'INSERT INTO task (id, created_by, engagement_id, title, due_date, deadline, waiting_on, estimate) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )),
    task: db.prepare<[string, number, string, string, string | null, number, string | null]>(
      'INSERT INTO task (id, created_by, engagement_id, title, due_date, deadline, waiting_on) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ),
    note: db.prepare<[string, number, string, string, string]>('INSERT INTO note (id, created_by, engagement_id, note_kind, text) VALUES (?, ?, ?, ?, ?)'),
    document: db.prepare<[string, number, string, string, string]>('INSERT INTO document (id, created_by, engagement_id, path, title) VALUES (?, ?, ?, ?, ?)'),
  };
}

const inserts = perDatabase(prepare);

export function projectWorkRows(events: readonly StoredEvent[], db: Database.Database): void {
  const statements = inserts(db);
  for (const event of events) {
    const { data, sequence } = event;
    const engagementId = event.subject.id;
    switch (event.type) {
      case 'task_added': {
        const row = [idFor('task', sequence), sequence, engagementId, text(data, 'title'), optionalText(data, 'dueDate'), data.deadline === true ? 1 : 0, optionalText(data, 'waitingOn')] as const;
        if (typeof data.estimate === 'number') statements.taskWithEstimate().run(...row, data.estimate);
        else statements.task.run(...row);
        break;
      }
      case 'note_added':
        statements.note.run(idFor('note', sequence), sequence, engagementId, text(data, 'noteKind'), text(data, 'text'));
        break;
      case 'document_added':
        statements.document.run(idFor('document', sequence), sequence, engagementId, text(data, 'path'), text(data, 'title'));
        break;
      default:
        break;
    }
  }
}
