import type { EventType, Field } from '../events/event-type.ts';
import type { SubjectKind } from '../events/subject.ts';

const text: Field = { kind: 'text', optional: false };
const optionalText: Field = { kind: 'text', optional: true };
const flag: Field = { kind: 'boolean', optional: true };

function eventType(name: string, subjectKinds: readonly SubjectKind[], fields: Record<string, Field>): EventType {
  return { name, subjectKinds, fields };
}

export const recordKinds = ['organization', 'contact', 'engagement'] as const;

export type RecordKind = (typeof recordKinds)[number];

export function isRecordKind(kind: string): kind is RecordKind {
  return (recordKinds as readonly string[]).includes(kind);
}

const channelOwners: readonly SubjectKind[] = ['contact', 'engagement'];

export const channelEventTypes: readonly string[] = ['channel_added', 'channel_changed', 'channel_retired', 'channel_checked', 'access_hint_set'];

export function isChannelEvent(type: string): boolean {
  return channelEventTypes.includes(type);
}

export const crmEventTypes: readonly EventType[] = [
  eventType('organization_created', ['organization'], { name: text }),
  eventType('organization_changed', ['organization'], { name: text }),
  eventType('contact_created', ['contact'], { organizationId: text, name: text }),
  eventType('contact_changed', ['contact'], { name: optionalText, organizationId: optionalText }),
  eventType('engagement_created', ['engagement'], {
    organizationId: text,
    name: text,
    engagementType: text,
    stage: optionalText,
    serviceLine: optionalText,
    source: optionalText,
    earlierEngagementId: optionalText,
    confirmNewServiceLine: flag,
    confirmNewSource: flag,
    folder: optionalText,
  }),
  eventType('engagement_changed', ['engagement'], {
    name: optionalText,
    engagementType: optionalText,
    serviceLine: optionalText,
    source: optionalText,
    confirmNewServiceLine: flag,
    confirmNewSource: flag,
    folder: optionalText,
  }),
  eventType('stage_changed', ['engagement'], { stage: text }),
  eventType('engagement_closed', ['engagement'], { closeReason: text }),
  eventType('engagement_reopened', ['engagement'], { stage: text }),
  eventType('contact_linked', ['engagement'], { contactId: text, engagementRole: text }),
  eventType('engagement_role_changed', ['engagement'], { contactId: text, engagementRole: text }),
  eventType('contact_unlinked', ['engagement'], { contactId: text }),
  eventType('waiting_on_set', ['engagement'], { contactId: text }),
  eventType('waiting_on_cleared', ['engagement'], {}),
  eventType('channel_added', channelOwners, { name: text, value: text, confirmNew: flag, accessHint: optionalText }),
  eventType('channel_changed', channelOwners, { channelId: text, value: text }),
  eventType('channel_retired', channelOwners, { channelId: text }),
  eventType('created_in_error', recordKinds, { reason: text }),
  eventType('contract_date_set', ['engagement'], { date: { kind: 'date', optional: false } }),
];

export const creationTypes: Readonly<Record<string, RecordKind>> = {
  organization_created: 'organization',
  contact_created: 'contact',
  engagement_created: 'engagement',
};

export const idPrefixes = {
  organization: 'org',
  contact: 'con',
  engagement: 'eng',
  channel: 'chn',
  engagement_contact: 'lnk',
  task: 'tsk',
  note: 'nte',
  document: 'doc',
  lead: 'led',
  lead_note: 'lnt',
} as const;

export const notVoidableTypes: readonly string[] = [...Object.keys(creationTypes), 'task_added', 'note_added', 'document_added'];

export function channelId(sequence: number): string {
  return `${idPrefixes.channel}_${String(sequence)}`;
}

export function linkId(sequence: number): string {
  return `${idPrefixes.engagement_contact}_${String(sequence)}`;
}

export function taskId(sequence: number): string {
  return `${idPrefixes.task}_${String(sequence)}`;
}

export function noteId(sequence: number): string {
  return `${idPrefixes.note}_${String(sequence)}`;
}

export function documentId(sequence: number): string {
  return `${idPrefixes.document}_${String(sequence)}`;
}

export function leadId(sequence: number): string {
  return `${idPrefixes.lead}_${String(sequence)}`;
}

export function leadNoteId(sequence: number): string {
  return `${idPrefixes.lead_note}_${String(sequence)}`;
}
