import type { StoredEvent } from '../events/event-store.ts';
import type { CloseReason, EngagementRole, EngagementType, Stage } from './enums.ts';
import { channelId, isChannelEvent } from './event-types.ts';
import { isWorkEvent } from '../work/event-types.ts';
import { initialWork, stepWork } from '../work/state.ts';
import { isRetiredType } from '../lead/event-types.ts';
import { stepLeads } from '../lead/state.ts';
import type { LeadState } from '../lead/state.ts';
import { websiteDomain } from './website.ts';
import type { DocumentState, LogEntryState, NoteState, TaskState } from '../work/state.ts';
import type { ContactRow, EngagementRow, OrganizationRow, RowOf } from './lookups.ts';

export type Channel = { channelId: string; name: string; value: string; accessHint: string | null; lastChecked: string | null };
export type Link = { contactId: string; engagementRole: EngagementRole };

export type OrganizationState = {
  id: string;
  name: string;
  createdInError: boolean;
  website: string | null;
  domain: string | null;
  doNotContact: boolean;
  leads: LeadState[];
};

export type ContactState = {
  id: string;
  name: string;
  organizationId: string;
  createdInError: boolean;
  channels: Channel[];
};

export type EngagementState = {
  id: string;
  organizationId: string;
  name: string;
  engagementType: EngagementType;
  serviceLine: string | null;
  source: string | null;
  earlierEngagementId: string | null;
  folder: string | null;
  stage: Stage;
  closeReason: CloseReason | null;
  hasContract: boolean;
  recordedAt: string;
  becameActiveAt: string | null;
  givenContractDate: string | null;
  links: Link[];
  channels: Channel[];
  mainChannel: Channel | null;
  createdInError: boolean;
  tasks: TaskState[];
  notesInForce: NoteState[];
  documents: DocumentState[];
  logEntries: LogEntryState[];
};

function isInEffect(event: StoredEvent): boolean {
  return event.voidedBy === null && event.type !== 'event_voided';
}

export function initialOrganization(row: OrganizationRow): OrganizationState {
  return { id: row.id, name: row.name, createdInError: false, website: null, domain: null, doNotContact: false, leads: [] };
}

export function textOf(data: Record<string, unknown>, field: string): string | undefined {
  const value = data[field];
  return typeof value === 'string' ? value : undefined;
}

function cleared(value: string | undefined, current: string | null): string | null {
  if (value === undefined) return current;
  return value === '' ? null : value;
}

function stepChannels(channels: Channel[], event: StoredEvent): Channel[] {
  const { data } = event;
  switch (event.type) {
    case 'channel_added':
      return [
        ...channels,
        {
          channelId: channelId(event.sequence),
          name: textOf(data, 'name') ?? '',
          value: textOf(data, 'value') ?? '',
          accessHint: textOf(data, 'accessHint') ?? null,
          lastChecked: null,
        },
      ];
    case 'channel_changed':
      return channels.map((channel) => (channel.channelId === data.channelId ? { ...channel, value: textOf(data, 'value') ?? channel.value } : channel));
    case 'channel_retired':
      return channels.filter((channel) => channel.channelId !== data.channelId);
    case 'channel_checked':
      return channels.map((channel) => (channel.channelId === data.channelId ? { ...channel, lastChecked: event.storedAt } : channel));
    case 'access_hint_set':
      return channels.map((channel) => (channel.channelId === data.channelId ? { ...channel, accessHint: textOf(data, 'accessHint') ?? channel.accessHint } : channel));
    default:
      return channels;
  }
}

export function stepOrganization(state: OrganizationState, event: StoredEvent): OrganizationState {
  const { data } = event;
  if (isRetiredType(event.type)) return { ...state, leads: stepLeads(state.leads, event) };
  switch (event.type) {
    case 'organization_changed':
      return { ...state, name: textOf(data, 'name') ?? state.name };
    case 'website_set': {
      const website = textOf(data, 'website') ?? '';
      return website === '' ? { ...state, website: null, domain: null } : { ...state, website, domain: websiteDomain(website) ?? null };
    }
    case 'do_not_contact_set':
      return { ...state, doNotContact: true };
    case 'created_in_error':
      return { ...state, createdInError: true };
    default:
      return state;
  }
}

export function foldOrganization(row: OrganizationRow, events: readonly StoredEvent[]): OrganizationState {
  return events.filter(isInEffect).reduce(stepOrganization, initialOrganization(row));
}

export function initialContact(row: ContactRow): ContactState {
  return { id: row.id, name: row.name, organizationId: row.organization_id, createdInError: false, channels: [] };
}

export function stepContact(state: ContactState, event: StoredEvent): ContactState {
  const { data } = event;
  if (isChannelEvent(event.type)) return { ...state, channels: stepChannels(state.channels, event) };
  switch (event.type) {
    case 'contact_changed':
      return { ...state, name: textOf(data, 'name') ?? state.name, organizationId: textOf(data, 'organizationId') ?? state.organizationId };
    case 'created_in_error':
      return { ...state, createdInError: true };
    default:
      return state;
  }
}

export function foldContact(row: ContactRow, events: readonly StoredEvent[]): ContactState {
  return events.filter(isInEffect).reduce(stepContact, initialContact(row));
}

export function initialEngagement(row: EngagementRow): EngagementState {
  return {
    id: row.id,
    organizationId: row.organization_id,
    name: row.name,
    engagementType: row.engagement_type as EngagementType,
    serviceLine: row.service_line,
    source: row.source,
    earlierEngagementId: row.earlier_engagement_id,
    folder: row.folder,
    stage: row.stage as Stage,
    closeReason: null,
    hasContract: row.stage === 'active',
    recordedAt: '',
    becameActiveAt: null,
    givenContractDate: null,
    links: [],
    channels: [],
    mainChannel: null,
    createdInError: false,
    ...initialWork(),
  };
}

function withContract(state: EngagementState): EngagementState {
  return { ...state, hasContract: state.becameActiveAt !== null || state.givenContractDate !== null };
}

export function stepEngagement(state: EngagementState, event: StoredEvent): EngagementState {
  const { data } = event;
  if (isChannelEvent(event.type)) {
    const channels = stepChannels(state.channels, event);
    return { ...state, channels, mainChannel: channels[0] ?? null };
  }
  if (isWorkEvent(event.type)) {
    const { tasks, notesInForce, documents, logEntries } = state;
    return { ...state, ...stepWork({ tasks, notesInForce, documents, logEntries }, event) };
  }
  switch (event.type) {
    case 'engagement_created':
      return withContract({ ...state, recordedAt: event.storedAt, becameActiveAt: data.stage === 'active' ? event.storedAt : null });
    case 'contract_date_set':
      return withContract({ ...state, givenContractDate: textOf(data, 'date') ?? state.givenContractDate });
    case 'engagement_changed':
      return {
        ...state,
        name: textOf(data, 'name') ?? state.name,
        engagementType: (textOf(data, 'engagementType') as EngagementType | undefined) ?? state.engagementType,
        serviceLine: cleared(textOf(data, 'serviceLine'), state.serviceLine),
        source: cleared(textOf(data, 'source'), state.source),
        folder: textOf(data, 'folder') ?? state.folder,
      };
    case 'stage_changed':
    case 'engagement_reopened': {
      const stage = (textOf(data, 'stage') ?? state.stage) as Stage;
      const becameActiveAt = state.becameActiveAt ?? (stage === 'active' ? event.storedAt : null);
      return withContract({ ...state, stage, closeReason: null, becameActiveAt });
    }
    case 'contact_linked': {
      const contactId = textOf(data, 'contactId') ?? '';
      const engagementRole = textOf(data, 'engagementRole') as EngagementRole;
      return { ...state, links: [...state.links, { contactId, engagementRole }] };
    }
    case 'engagement_role_changed': {
      const contactId = textOf(data, 'contactId');
      const engagementRole = textOf(data, 'engagementRole') as EngagementRole;
      return { ...state, links: state.links.map((link) => (link.contactId === contactId ? { ...link, engagementRole } : link)) };
    }
    case 'contact_unlinked': {
      const contactId = textOf(data, 'contactId');
      return { ...state, links: state.links.filter((link) => link.contactId !== contactId) };
    }
    case 'created_in_error':
      return { ...state, createdInError: true };
    case 'engagement_closed':
      return { ...state, stage: 'closed', closeReason: (textOf(data, 'closeReason') ?? null) as CloseReason | null };
    default:
      return state;
  }
}

export function foldEngagement(row: EngagementRow, events: readonly StoredEvent[]): EngagementState {
  return events.filter(isInEffect).reduce(stepEngagement, initialEngagement(row));
}

export type SubjectState =
  | { kind: 'organization'; state: OrganizationState }
  | { kind: 'contact'; state: ContactState }
  | { kind: 'engagement'; state: EngagementState };

export function initialSubject(kind: SubjectState['kind'], row: RowOf[typeof kind]): SubjectState {
  switch (kind) {
    case 'organization':
      return { kind, state: initialOrganization(row) };
    case 'contact':
      return { kind, state: initialContact(row as ContactRow) };
    case 'engagement':
      return { kind, state: initialEngagement(row as EngagementRow) };
  }
}

export function stepSubject(subject: SubjectState, event: StoredEvent): SubjectState {
  if (!isInEffect(event)) return subject;
  switch (subject.kind) {
    case 'organization':
      return { kind: subject.kind, state: stepOrganization(subject.state, event) };
    case 'contact':
      return { kind: subject.kind, state: stepContact(subject.state, event) };
    case 'engagement':
      return { kind: subject.kind, state: stepEngagement(subject.state, event) };
  }
}

export function foldSubject(kind: SubjectState['kind'], row: RowOf[typeof kind], events: readonly StoredEvent[]): SubjectState {
  return events.reduce(stepSubject, initialSubject(kind, row));
}
