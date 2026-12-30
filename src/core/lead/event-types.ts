import type { EventType, Field } from '../events/event-type.ts';
import type { SubjectKind } from '../events/subject.ts';

const text: Field = { kind: 'text', optional: false };
const optionalText: Field = { kind: 'text', optional: true };
const date: Field = { kind: 'date', optional: false };
const optionalDate: Field = { kind: 'date', optional: true };
const flag: Field = { kind: 'boolean', optional: true };

const onOrganization: readonly SubjectKind[] = ['organization'];

function eventType(name: string, fields: Record<string, Field>): EventType {
  return { name, subjectKinds: onOrganization, fields };
}

export const leadEventTypes: readonly EventType[] = [
  eventType('website_set', { website: text }),
  eventType('do_not_contact_set', {}),
  eventType('lead_added', { serviceLine: text, source: text, contactId: optionalText, confirmNewServiceLine: flag, confirmNewSource: flag }),
  eventType('touch_added', { leadId: text, channel: text, summary: text, warmUp: flag, followUp: optionalDate, confirmNewChannel: flag }),
  eventType('follow_up_set', { leadId: text, date }),
  eventType('lead_contact_changed', { leadId: text, contactId: text }),
  eventType('lead_note_added', { leadId: text, text }),
  eventType('lead_note_retired', { leadId: text, noteId: text }),
  eventType('lead_converted', { leadId: text, engagementId: text }),
  eventType('lead_dropped', { leadId: text, reason: text }),
  eventType('lead_created_in_error', { leadId: text, reason: text }),
];

export const leadEventNames: readonly string[] = leadEventTypes.map((type) => type.name);

// Stored events stay readable, so these stay registered, but the core takes no new ones.
export const retiredTypes: readonly string[] = leadEventNames.filter((name) => name !== 'website_set' && name !== 'do_not_contact_set');

export function isRetiredType(type: string): boolean {
  return retiredTypes.includes(type);
}
