import type Database from 'better-sqlite3';
import { recordKinds } from '../../src/core/crm/event-types.ts';
import type { RecordKind } from '../../src/core/crm/event-types.ts';
import type { RowOf } from '../../src/core/crm/lookups.ts';
import { readSubject } from '../../src/core/crm/read.ts';
import { foldSubject } from '../../src/core/crm/state.ts';
import type { ContactState, EngagementState, OrganizationState, SubjectState } from '../../src/core/crm/state.ts';
import type { StoredEvent } from '../../src/core/events/index.ts';

export type Fold = (kind: RecordKind, row: RowOf[RecordKind], events: readonly StoredEvent[]) => SubjectState;

type EventRow = { sequence: number; subject_kind: string; subject_id: string; event_type: string; data: string; stored_at: string; voids: number | null; voided_by: number | null };

function eventsFor(db: Database.Database, kind: string, id: string): StoredEvent[] {
  return db
    .prepare<[string, string], EventRow>(
      'SELECT e.*, (SELECT v.sequence FROM event v WHERE v.voids = e.sequence) AS voided_by FROM event e WHERE subject_kind = ? AND subject_id = ? ORDER BY sequence',
    )
    .all(kind, id)
    .map((row) => ({
      sequence: row.sequence,
      subject: { kind: row.subject_kind as RecordKind, id: row.subject_id },
      type: row.event_type,
      data: JSON.parse(row.data) as Record<string, unknown>,
      storedAt: row.stored_at,
      voids: row.voids,
      voidedBy: row.voided_by,
    }));
}

function foldAll(db: Database.Database, fold: Fold) {
  const all = { organization: new Map<string, OrganizationState>(), contact: new Map<string, ContactState>(), engagement: new Map<string, EngagementState>() };
  for (const kind of recordKinds) {
    for (const row of db.prepare<[], RowOf[RecordKind]>(`SELECT * FROM ${kind} ORDER BY created_by`).all()) {
      const folded = fold(kind, row, eventsFor(db, kind, row.id));
      (all[kind] as Map<string, unknown>).set(row.id, folded.state);
    }
  }
  return all;
}

function expectedLists(kind: RecordKind, state: SubjectState['state'], all: ReturnType<typeof foldAll>, readKeys: readonly string[]): Record<string, unknown> {
  const live = <T extends { createdInError: boolean }>(map: Map<string, T>) => [...map.values()].filter((item) => !item.createdInError);
  const organizationOf = (id: string) => ({ organizationId: id, name: all.organization.get(id)?.name });
  const lists: Record<string, unknown> = {};
  if (kind === 'organization') {
    lists.leads = (state as OrganizationState).leads.map((lead) => ({
      leadId: lead.leadId,
      serviceLine: lead.serviceLine,
      status: lead.status,
      leadStage: lead.leadStage,
      followUp: lead.followUp,
      createdInError: lead.createdInError,
    }));
    lists.engagements = live(all.engagement)
      .filter((engagement) => engagement.organizationId === state.id)
      .map((engagement) => ({ engagementId: engagement.id, name: engagement.name, stage: engagement.stage, hasContract: engagement.hasContract }));
    lists.contacts = live(all.contact)
      .filter((contact) => contact.organizationId === state.id)
      .map((contact) => ({ contactId: contact.id, name: contact.name }));
  }
  if (kind === 'contact') {
    const contact = state as ContactState;
    lists.organization = organizationOf(contact.organizationId);
    lists.engagements = live(all.engagement).flatMap((engagement) =>
      engagement.links
        .filter((link) => link.contactId === contact.id)
        .map((link) => ({ engagementId: engagement.id, name: engagement.name, stage: engagement.stage, engagementRole: link.engagementRole })),
    );
  }
  if (kind === 'engagement') {
    const engagement = state as EngagementState;
    lists.organization = organizationOf(engagement.organizationId);
    lists.contacts = engagement.links
      .filter((link) => all.contact.get(link.contactId)?.createdInError === false)
      .map((link) => ({ contactId: link.contactId, name: all.contact.get(link.contactId)?.name, engagementRole: link.engagementRole }));
    lists.openTasks = engagement.tasks
      .filter((task) => task.status === 'open')
      .map((task) => ({
        taskId: task.taskId,
        title: task.title,
        dueDate: task.dueDate,
        deadline: task.deadline,
        waitingOn: task.waitingOn === null ? null : { contactId: task.waitingOn, name: all.contact.get(task.waitingOn)?.name },
        waitingSince: task.waitingSince,
        estimate: task.estimate,
      }));
    lists.laterEngagementIds = live(all.engagement)
      .filter((later) => later.earlierEngagementId === engagement.id)
      .map((later) => later.id);
  }
  return Object.fromEntries(Object.entries(lists).filter(([key]) => readKeys.includes(key)));
}

export function checkFoldAgreement(db: Database.Database, fold: Fold = foldSubject): string[] {
  const all = foldAll(db, fold);
  const problems: string[] = [];
  for (const kind of recordKinds) {
    for (const [id, state] of all[kind] as Map<string, SubjectState['state']>) {
      const read = readSubject(db, { kind, id });
      if (read.status !== 'ok') {
        problems.push(`${kind}:${id}`);
        continue;
      }
      const readState = read.state as Record<string, unknown>;
      const readKeys = Object.keys(readState);
      const expected: Record<string, unknown> = {
        ...Object.fromEntries(Object.entries(state).filter(([key]) => readKeys.includes(key))),
        ...expectedLists(kind, state, all, readKeys),
      };
      if (JSON.stringify(sortKeys(expected)) !== JSON.stringify(sortKeys(readState))) problems.push(`${kind}:${id}`);
    }
  }
  return problems;
}

function sortKeys(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]]));
}
