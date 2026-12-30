import type { EventType, Field } from '../events/event-type.ts';
import type { SubjectKind } from '../events/subject.ts';

const text: Field = { kind: 'text', optional: false };
const optionalText: Field = { kind: 'text', optional: true };
const optionalDate: Field = { kind: 'date', optional: true };
const flag: Field = { kind: 'boolean', optional: true };
const estimate: Field = { kind: 'integer', optional: true, min: 5, max: 480 };

const onEngagement: readonly SubjectKind[] = ['engagement'];
const channelOwners: readonly SubjectKind[] = ['contact', 'engagement'];

export const workEventTypes: readonly EventType[] = [
  { name: 'task_added', subjectKinds: onEngagement, fields: { title: text, dueDate: optionalDate, deadline: flag, waitingOn: optionalText, estimate } },
  {
    name: 'task_changed',
    subjectKinds: onEngagement,
    fields: {
      taskId: text,
      title: optionalText,
      dueDate: { ...optionalDate, nullable: true },
      deadline: flag,
      waitingOn: { ...optionalText, nullable: true },
      estimate: { ...estimate, nullable: true },
    },
  },
  { name: 'task_closed', subjectKinds: onEngagement, fields: { taskId: text } },
  { name: 'task_dropped', subjectKinds: onEngagement, fields: { taskId: text } },
  { name: 'note_added', subjectKinds: onEngagement, fields: { noteKind: text, text } },
  { name: 'note_retired', subjectKinds: onEngagement, fields: { noteId: text } },
  { name: 'log_entry_added', subjectKinds: onEngagement, fields: { text, taskId: optionalText } },
  { name: 'document_added', subjectKinds: onEngagement, fields: { path: text, title: text } },
  { name: 'document_changed', subjectKinds: onEngagement, fields: { documentId: text, title: text } },
  { name: 'channel_checked', subjectKinds: channelOwners, fields: { channelId: text } },
  { name: 'access_hint_set', subjectKinds: channelOwners, fields: { channelId: text, accessHint: text } },
];

const engagementWorkTypes: readonly string[] = workEventTypes.filter((type) => !type.subjectKinds.includes('contact')).map((type) => type.name);

export function isWorkEvent(type: string): boolean {
  return engagementWorkTypes.includes(type);
}
