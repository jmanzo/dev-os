import type Database from 'better-sqlite3';

type EventRow = { sequence: number; subject_kind: string; subject_id: string; event_type: string; data: string };
type Data = Record<string, unknown>;

const optional = (value: unknown): unknown => value ?? null;

const creationRows: Readonly<Record<string, { table: string; columns: (data: Data) => Data }>> = {
  organization_created: { table: 'organization', columns: (data) => ({ name: data.name }) },
  contact_created: { table: 'contact', columns: (data) => ({ organization_id: data.organizationId, name: data.name }) },
  engagement_created: {
    table: 'engagement',
    columns: (data) => ({
      organization_id: data.organizationId,
      name: data.name,
      engagement_type: data.engagementType,
      stage: data.stage ?? 'identified',
      service_line: optional(data.serviceLine),
      source: optional(data.source),
      earlier_engagement_id: optional(data.earlierEngagementId),
      folder: optional(data.folder),
    }),
  },
};

export function expectedRow(event: EventRow): { table: string; row: Data } | undefined {
  const data = JSON.parse(event.data) as Data;
  const created = creationRows[event.event_type];
  if (created) return { table: created.table, row: { id: event.subject_id, created_by: event.sequence, ...created.columns(data) } };
  if (event.event_type === 'channel_added') {
    const owner = event.subject_kind === 'contact' ? { contact_id: event.subject_id, engagement_id: null } : { contact_id: null, engagement_id: event.subject_id };
    return { table: 'channel', row: { id: `chn_${String(event.sequence)}`, created_by: event.sequence, ...owner, name: data.name, value: data.value, access_hint: optional(data.accessHint) } };
  }
  if (event.event_type === 'contact_linked') {
    return {
      table: 'engagement_contact',
      row: { id: `lnk_${String(event.sequence)}`, created_by: event.sequence, engagement_id: event.subject_id, contact_id: data.contactId, engagement_role: data.engagementRole },
    };
  }
  const work: Readonly<Record<string, { table: string; prefix: string; columns: (data: Data) => Data }>> = {
    task_added: {
      table: 'task',
      prefix: 'tsk',
      columns: (data) => ({ title: data.title, due_date: optional(data.dueDate), deadline: data.deadline === true ? 1 : 0, waiting_on: optional(data.waitingOn), estimate: optional(data.estimate) }),
    },
    note_added: { table: 'note', prefix: 'nte', columns: (data) => ({ note_kind: data.noteKind, text: data.text }) },
    document_added: { table: 'document', prefix: 'doc', columns: (data) => ({ path: data.path, title: data.title }) },
  };
  const added = work[event.event_type];
  if (added) {
    return {
      table: added.table,
      row: { id: `${added.prefix}_${String(event.sequence)}`, created_by: event.sequence, engagement_id: event.subject_id, ...added.columns(data) },
    };
  }
  return undefined;
}

export function checkRowAgreement(db: Database.Database, tables: readonly string[]): string[] {
  const problems: string[] = [];
  const events = db.prepare<[], EventRow>('SELECT sequence, subject_kind, subject_id, event_type, data FROM event ORDER BY sequence').all();
  const expected = new Map<string, Record<string, unknown>>();
  for (const event of events) {
    const found = expectedRow(event);
    if (found && tables.includes(found.table)) expected.set(`${found.table}.${String(found.row.id)}`, found.row);
  }
  for (const table of tables) {
    for (const actual of db.prepare<[], Record<string, unknown>>(`SELECT * FROM ${table}`).all()) {
      const key = `${table}.${String(actual.id)}`;
      const row = expected.get(key);
      if (!row) {
        problems.push(`${key}: no creation event`);
        continue;
      }
      expected.delete(key);
      for (const column of new Set([...Object.keys(actual), ...Object.keys(row)])) {
        if (actual[column] !== row[column]) problems.push(`${key}.${column}`);
      }
    }
  }
  for (const key of expected.keys()) problems.push(`${key}: no row`);
  return problems;
}
