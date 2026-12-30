import type Database from 'better-sqlite3';
import { perDatabase } from '../db/per-database.ts';
import { subjectVersionSql } from '../events/event-store.ts';
import type { StoredEvent } from '../events/event-store.ts';
import type { Subject } from '../events/subject.ts';
import type { RecordKind } from './event-types.ts';
import { foldSubject } from './state.ts';
import type { ContactState, EngagementState, OrganizationState, SubjectState } from './state.ts';

export type OrganizationRow = { id: string; created_by: number; name: string };
export type ContactRow = { id: string; created_by: number; organization_id: string; name: string };
export type EngagementRow = {
  id: string;
  created_by: number;
  organization_id: string;
  name: string;
  engagement_type: string;
  stage: string;
  service_line: string | null;
  source: string | null;
  earlier_engagement_id: string | null;
  folder: string | null;
};
export type RowOf = { organization: OrganizationRow; contact: ContactRow; engagement: EngagementRow };

type EventRow = {
  sequence: number;
  subject_kind: Subject['kind'];
  subject_id: string;
  event_type: string;
  data: string;
  stored_at: string;
  voids: number | null;
  voided_by: number | null;
};

function prepare(db: Database.Database) {
  return {
    organization: db.prepare<[string], OrganizationRow>('SELECT * FROM organization WHERE id = ?'),
    contact: db.prepare<[string], ContactRow>('SELECT * FROM contact WHERE id = ?'),
    engagement: db.prepare<[string], EngagementRow>('SELECT * FROM engagement WHERE id = ?'),
    events: db.prepare<[string, string], EventRow>(
      'SELECT e.sequence, e.subject_kind, e.subject_id, e.event_type, e.data, e.stored_at, e.voids, v.sequence AS voided_by FROM event e LEFT JOIN event v ON v.voids = e.sequence WHERE e.subject_kind = ? AND e.subject_id = ? ORDER BY e.sequence',
    ),
    event: db.prepare<[number], EventRow>(
      'SELECT e.sequence, e.subject_kind, e.subject_id, e.event_type, e.data, e.stored_at, e.voids, v.sequence AS voided_by FROM event e LEFT JOIN event v ON v.voids = e.sequence WHERE e.sequence = ?',
    ),
    version: db.prepare<[string, string], { version: number }>(subjectVersionSql),
    note: db.prepare<[string], { note_kind: string; engagement_id: string }>('SELECT note_kind, engagement_id FROM note WHERE id = ?'),
  };
}

const statements = perDatabase(prepare);

const websiteStatement = perDatabase((db: Database.Database) =>
  db.prepare<[], { organization_id: string; website: string }>(
    "SELECT e.subject_id AS organization_id, json_extract(e.data, '$.website') AS website FROM event e WHERE e.event_type = 'website_set' AND NOT EXISTS (SELECT 1 FROM event v WHERE v.voids = e.sequence) AND NOT EXISTS (SELECT 1 FROM event m WHERE m.subject_kind = 'organization' AND m.subject_id = e.subject_id AND m.event_type = 'created_in_error' AND NOT EXISTS (SELECT 1 FROM event mv WHERE mv.voids = m.sequence)) ORDER BY e.sequence",
  ),
);

function toStored(row: EventRow): StoredEvent {
  return {
    sequence: row.sequence,
    subject: { kind: row.subject_kind, id: row.subject_id },
    type: row.event_type,
    data: JSON.parse(row.data) as Record<string, unknown>,
    storedAt: row.stored_at,
    voids: row.voids,
    voidedBy: row.voided_by,
  };
}

export function row<K extends RecordKind>(db: Database.Database, kind: K, id: string): RowOf[K] | undefined {
  return statements(db)[kind].get(id) as RowOf[K] | undefined;
}

export function eventsOf(db: Database.Database, subject: Subject): StoredEvent[] {
  return statements(db).events.all(subject.kind, subject.id).map(toStored);
}

export function eventAt(db: Database.Database, sequence: number): StoredEvent | undefined {
  const found = statements(db).event.get(sequence);
  return found ? toStored(found) : undefined;
}

export function versionOf(db: Database.Database, subject: Subject): number {
  return statements(db).version.get(subject.kind, subject.id)?.version ?? 0;
}

export function stateOf(db: Database.Database, kind: RecordKind, id: string): SubjectState | undefined {
  const found = row(db, kind, id);
  if (!found) return undefined;
  return foldSubject(kind, found, eventsOf(db, { kind, id }));
}

export function stateAt(db: Database.Database, kind: RecordKind, id: string, version: number): SubjectState | undefined {
  const found = row(db, kind, id);
  if (!found) return undefined;
  const events = eventsOf(db, { kind, id })
    .filter((event) => event.sequence <= version)
    .map((event) => (event.voidedBy !== null && event.voidedBy > version ? { ...event, voidedBy: null } : event));
  return foldSubject(kind, found, events);
}

export function currentWebsites(db: Database.Database): Map<string, string> {
  const latest = new Map<string, string>();
  for (const entry of websiteStatement(db).all()) latest.set(entry.organization_id, entry.website);
  return latest;
}

export function noteKindOf(db: Database.Database, noteId: string): string | undefined {
  return statements(db).note.get(noteId)?.note_kind;
}

export function noteEngagementOf(db: Database.Database, noteId: string): string | undefined {
  return statements(db).note.get(noteId)?.engagement_id;
}

function prepareListStatements(db: Database.Database) {
  return {
    contactsByOrganization: db.prepare<[string, string], { id: string }>(
      "SELECT id FROM contact WHERE organization_id = ? OR id IN (SELECT subject_id FROM event WHERE event_type = 'contact_changed' AND json_extract(data, '$.organizationId') = ?) ORDER BY created_by",
    ),
    engagementsByContact: db.prepare<[string], { id: string }>(
      'SELECT DISTINCT engagement_id AS id FROM engagement_contact WHERE contact_id = ? ORDER BY created_by',
    ),
    laterEngagements: db.prepare<[string], { id: string }>(
      'SELECT id FROM engagement WHERE earlier_engagement_id = ? ORDER BY created_by',
    ),
    sources: db.prepare<[string, string], { value: string }>(
      "SELECT source AS value FROM engagement WHERE source IS NOT NULL UNION SELECT json_extract(e.data, '$.source') FROM event e WHERE e.event_type = 'engagement_changed' AND json_extract(e.data, '$.source') <> '' AND NOT EXISTS (SELECT 1 FROM event v WHERE v.voids = e.sequence) AND e.sequence NOT IN (SELECT value FROM json_each(?)) UNION SELECT json_extract(e.data, '$.source') FROM event e WHERE e.event_type = 'spend_added' AND NOT EXISTS (SELECT 1 FROM event v WHERE v.voids = e.sequence) AND e.sequence NOT IN (SELECT value FROM json_each(?)) UNION SELECT json_extract(data, '$.source') FROM event WHERE event_type = 'lead_added'",
    ),
    serviceLines: db.prepare<[string], { value: string }>(
      "SELECT service_line AS value FROM engagement WHERE service_line IS NOT NULL UNION SELECT json_extract(e.data, '$.serviceLine') FROM event e WHERE e.event_type = 'engagement_changed' AND json_extract(e.data, '$.serviceLine') <> '' AND NOT EXISTS (SELECT 1 FROM event v WHERE v.voids = e.sequence) AND e.sequence NOT IN (SELECT value FROM json_each(?)) UNION SELECT json_extract(data, '$.serviceLine') FROM event WHERE event_type = 'lead_added'",
    ),
    channelNames: db.prepare<[], { value: string }>(
      "SELECT DISTINCT name AS value FROM channel UNION SELECT json_extract(e.data, '$.channel') FROM event e WHERE e.event_type = 'touch_added' AND NOT EXISTS (SELECT 1 FROM event v WHERE v.voids = e.sequence)",
    ),
    allEngagements: db.prepare<[], { id: string }>('SELECT id FROM engagement ORDER BY created_by'),
    engagementsByOrganization: db.prepare<[string], { id: string }>(
      'SELECT id FROM engagement WHERE organization_id = ? ORDER BY created_by',
    ),
  };
}

const listStatements = perDatabase(prepareListStatements);

export function allEngagementIds(db: Database.Database): string[] {
  return listStatements(db)
    .allEngagements.all()
    .map((entry) => entry.id);
}

export function contactState(db: Database.Database, id: string): ContactState | undefined {
  const found = stateOf(db, 'contact', id);
  return found?.kind === 'contact' ? found.state : undefined;
}

export function engagementState(db: Database.Database, id: string): EngagementState | undefined {
  const found = stateOf(db, 'engagement', id);
  return found?.kind === 'engagement' ? found.state : undefined;
}

export function organizationState(db: Database.Database, id: string): OrganizationState | undefined {
  const found = stateOf(db, 'organization', id);
  return found?.kind === 'organization' ? found.state : undefined;
}

export function currentContactsOf(db: Database.Database, organizationId: string): ContactState[] {
  return listStatements(db)
    .contactsByOrganization.all(organizationId, organizationId)
    .flatMap((entry) => contactState(db, entry.id) ?? [])
    .filter((contact) => contact.organizationId === organizationId);
}

export function engagementsOf(db: Database.Database, organizationId: string): EngagementState[] {
  return listStatements(db)
    .engagementsByOrganization.all(organizationId)
    .flatMap((entry) => engagementState(db, entry.id) ?? []);
}

export function linkedEngagementsOf(db: Database.Database, contactId: string): EngagementState[] {
  return listStatements(db)
    .engagementsByContact.all(contactId)
    .flatMap((entry) => engagementState(db, entry.id) ?? [])
    .filter((engagement) => engagement.links.some((link) => link.contactId === contactId));
}

export function laterEngagementsOf(db: Database.Database, engagementId: string): EngagementState[] {
  return listStatements(db)
    .laterEngagements.all(engagementId)
    .flatMap((entry) => engagementState(db, entry.id) ?? []);
}

export type Vocabulary = 'source' | 'service_line' | 'channel_name';

export function vocabularyValues(db: Database.Database, vocabulary: Vocabulary, voided: readonly number[] = []): string[] {
  const found = listStatements(db);
  const list = JSON.stringify(voided);
  const entries =
    vocabulary === 'channel_name' ? found.channelNames.all() : vocabulary === 'source' ? found.sources.all(list, list) : found.serviceLines.all(list);
  return entries.map((entry) => entry.value);
}

export function liveContactsOf(db: Database.Database, organizationId: string): ContactState[] {
  return currentContactsOf(db, organizationId).filter((contact) => !contact.createdInError);
}

export function liveEngagementsOf(db: Database.Database, organizationId: string): EngagementState[] {
  return engagementsOf(db, organizationId).filter((engagement) => !engagement.createdInError);
}

export function currentEngagementsOf(db: Database.Database, contactId: string): EngagementState[] {
  return linkedEngagementsOf(db, contactId).filter((engagement) => !engagement.createdInError);
}
