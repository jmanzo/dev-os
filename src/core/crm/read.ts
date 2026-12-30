import type Database from 'better-sqlite3';
import { invalidResult } from '../events/domain.ts';
import type { Invalid } from '../events/domain.ts';
import { checkSubjectId, isSubjectKind } from '../events/subject.ts';
import type { Subject } from '../events/subject.ts';
import { isRecordKind } from './event-types.ts';
import {
  contactState,
  currentEngagementsOf,
  laterEngagementsOf,
  liveContactsOf,
  liveEngagementsOf,
  organizationState,
  stateOf,
  versionOf,
} from './lookups.ts';
import type { ContactState, EngagementState, OrganizationState, SubjectState } from './state.ts';
import type { TaskState } from '../work/state.ts';

export type LeadSummary = { leadId: string; serviceLine: string; status: string; leadStage: string; followUp: string | null; createdInError: boolean };

export type OrganizationRead = Omit<OrganizationState, 'leads'> & {
  leads: LeadSummary[];
  engagements: { engagementId: string; name: string; stage: string; hasContract: boolean }[];
  contacts: { contactId: string; name: string }[];
};

export type ContactRead = ContactState & {
  organization: { organizationId: string; name: string };
  engagements: { engagementId: string; name: string; stage: string; engagementRole: string }[];
};

export type OpenTask = Omit<TaskState, 'waitingOn' | 'status' | 'sequence' | 'lastLogEntryAt' | 'closedAt'> & { waitingOn: { contactId: string; name: string } | null };

export type EngagementRead = Omit<EngagementState, 'channels' | 'links' | 'tasks' | 'logEntries' | 'recordedAt' | 'becameActiveAt' | 'givenContractDate'> & {
  openTasks: OpenTask[];
  organization: { organizationId: string; name: string };
  contacts: { contactId: string; name: string; engagementRole: string }[];
  laterEngagementIds: string[];
};

export type SubjectRead = OrganizationRead | ContactRead | EngagementRead;

export type ReadSubjectResult = { status: 'ok'; subject: Subject; version: number; state: SubjectRead } | Invalid;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function organizationOf(db: Database.Database, organizationId: string): { organizationId: string; name: string } {
  return { organizationId, name: organizationState(db, organizationId)?.name ?? '' };
}

export function openTasksOf(db: Database.Database, state: EngagementState): OpenTask[] {
  return state.tasks
    .filter((task) => task.status === 'open')
    .map((task) => ({
      taskId: task.taskId,
      title: task.title,
      dueDate: task.dueDate,
      deadline: task.deadline,
      waitingOn: task.waitingOn === null ? null : { contactId: task.waitingOn, name: contactState(db, task.waitingOn)?.name ?? '' },
      waitingSince: task.waitingSince,
      estimate: task.estimate,
    }));
}

export function presentState(db: Database.Database, subject: SubjectState): SubjectRead {
  switch (subject.kind) {
    case 'organization': {
      const { state } = subject;
      return {
        ...state,
        leads: state.leads.map((lead) => ({
          leadId: lead.leadId,
          serviceLine: lead.serviceLine,
          status: lead.status,
          leadStage: lead.leadStage,
          followUp: lead.followUp,
          createdInError: lead.createdInError,
        })),
        engagements: liveEngagementsOf(db, state.id).map((engagement) => ({
          engagementId: engagement.id,
          name: engagement.name,
          stage: engagement.stage,
          hasContract: engagement.hasContract,
        })),
        contacts: liveContactsOf(db, state.id).map((contact) => ({ contactId: contact.id, name: contact.name })),
      };
    }
    case 'contact': {
      const { state } = subject;
      return {
        ...state,
        organization: organizationOf(db, state.organizationId),
        engagements: currentEngagementsOf(db, state.id).flatMap((engagement) =>
          engagement.links
            .filter((link) => link.contactId === state.id)
            .map((link) => ({ engagementId: engagement.id, name: engagement.name, stage: engagement.stage, engagementRole: link.engagementRole })),
        ),
      };
    }
    case 'engagement': {
      const state = subject.state;
      return {
        id: state.id,
        organization: organizationOf(db, state.organizationId),
        organizationId: state.organizationId,
        name: state.name,
        engagementType: state.engagementType,
        serviceLine: state.serviceLine,
        source: state.source,
        earlierEngagementId: state.earlierEngagementId,
        folder: state.folder,
        laterEngagementIds: laterEngagementsOf(db, state.id)
          .filter((later) => !later.createdInError)
          .map((later) => later.id),
        stage: state.stage,
        closeReason: state.closeReason,
        hasContract: state.hasContract,
        contacts: state.links.flatMap((link) => {
          const linked = contactState(db, link.contactId);
          return linked && !linked.createdInError ? [{ contactId: link.contactId, name: linked.name, engagementRole: link.engagementRole }] : [];
        }),
        mainChannel: state.mainChannel,
        openTasks: openTasksOf(db, state),
        notesInForce: state.notesInForce,
        documents: state.documents,
        createdInError: state.createdInError,
      };
    }
  }
}

export function readSubject(db: Database.Database, input: unknown): ReadSubjectResult {
  if (!isRecord(input)) return invalidResult('subject', 'not_object');
  const { kind, id } = input;
  if (!isSubjectKind(kind)) return invalidResult('subject.kind', 'wrong_kind');
  if (!checkSubjectId(id)) return invalidResult('subject.id', 'wrong_kind');
  if (!isRecordKind(kind)) return invalidResult('subject.id', 'not_found');
  const found = stateOf(db, kind, id);
  if (!found) return invalidResult('subject.id', 'not_found');
  const subject = { kind, id };
  return { status: 'ok', subject, version: versionOf(db, subject), state: presentState(db, found) };
}
