import type Database from 'better-sqlite3';
import { perDatabase } from '../db/per-database.ts';
import type { StoredEvent } from '../events/event-store.ts';
import type { RecordKind } from './event-types.ts';
import { channelId, creationTypes, linkId } from './event-types.ts';
import type { RowOf } from './lookups.ts';
import { textOf } from './state.ts';
import { projectWorkRows } from '../work/project.ts';

type Data = Record<string, unknown>;

function text(data: Data, field: string): string {
  return textOf(data, field) ?? '';
}

function optional(data: Data, field: string): string | null {
  return textOf(data, field) ?? null;
}

export function rowFromCreation<K extends RecordKind>(kind: K, id: string, createdBy: number, data: Data): RowOf[K] {
  const rows: { [P in RecordKind]: () => RowOf[P] } = {
    organization: () => ({ id, created_by: createdBy, name: text(data, 'name') }),
    contact: () => ({ id, created_by: createdBy, organization_id: text(data, 'organizationId'), name: text(data, 'name') }),
    engagement: () => ({
      id,
      created_by: createdBy,
      organization_id: text(data, 'organizationId'),
      name: text(data, 'name'),
      engagement_type: text(data, 'engagementType'),
      stage: optional(data, 'stage') ?? 'identified',
      service_line: optional(data, 'serviceLine'),
      source: optional(data, 'source'),
      earlier_engagement_id: optional(data, 'earlierEngagementId'),
      folder: optional(data, 'folder'),
    }),
  };
  return rows[kind]();
}

function prepare(db: Database.Database) {
  return {
    organization: db.prepare('INSERT INTO organization (id, created_by, name) VALUES (@id, @created_by, @name)'),
    contact: db.prepare(
      'INSERT INTO contact (id, created_by, organization_id, name) VALUES (@id, @created_by, @organization_id, @name)',
    ),
    channel: db.prepare('INSERT INTO channel (id, created_by, contact_id, engagement_id, name, value, access_hint) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    engagement_contact: db.prepare(
      'INSERT INTO engagement_contact (id, created_by, engagement_id, contact_id, engagement_role) VALUES (?, ?, ?, ?, ?)',
    ),
    engagement: db.prepare(
      'INSERT INTO engagement (id, created_by, organization_id, name, engagement_type, stage, service_line, source, earlier_engagement_id, folder) VALUES (@id, @created_by, @organization_id, @name, @engagement_type, @stage, @service_line, @source, @earlier_engagement_id, @folder)',
    ),
  };
}

const insertStatements = perDatabase(prepare);

export function projectRows(events: readonly StoredEvent[], db: Database.Database): void {
  const inserts = insertStatements(db);
  for (const event of events) {
    const kind = creationTypes[event.type];
    if (kind !== undefined) inserts[kind].run(rowFromCreation(kind, event.subject.id, event.sequence, event.data));
    if (event.type === 'channel_added') {
      const owner = event.subject.kind === 'contact' ? [event.subject.id, null] : [null, event.subject.id];
      inserts.channel.run(channelId(event.sequence), event.sequence, ...owner, text(event.data, 'name'), text(event.data, 'value'), optional(event.data, 'accessHint'));
    }
    if (event.type === 'contact_linked') {
      inserts.engagement_contact.run(
        linkId(event.sequence),
        event.sequence,
        event.subject.id,
        text(event.data, 'contactId'),
        text(event.data, 'engagementRole'),
      );
    }
  }
  projectWorkRows(events, db);
}
