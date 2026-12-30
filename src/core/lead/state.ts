import type { StoredEvent } from '../events/event-store.ts';
import { leadId as leadIdOf, leadNoteId } from '../crm/event-types.ts';
import { nextStep } from './sequence.ts';

export type LeadStatus = 'open' | 'converted' | 'dropped';
export type LeadStage = 'to_contact' | 'contacted';

export type TouchState = {
  sequence: number;
  at: string;
  channel: string;
  summary: string;
  warmUp: boolean;
  followUp: string | null;
};

export type LeadNote = { noteId: string; text: string; retired: boolean };
export type ContactChange = { sequence: number; at: string; from: string | null; to: string };
export type FollowUpChange = { sequence: number; at: string; date: string };

export type LeadState = {
  leadId: string;
  sequence: number;
  serviceLine: string;
  source: string;
  contactId: string | null;
  addedAt: string;
  touches: TouchState[];
  step: number;
  leadStage: LeadStage;
  nextStep: number | null;
  followUp: string | null;
  status: LeadStatus;
  dropReason: string | null;
  engagementId: string | null;
  notes: LeadNote[];
  contactChanges: ContactChange[];
  followUpChanges: FollowUpChange[];
  createdInError: boolean;
};

type Data = Record<string, unknown>;

function textOf(data: Data, field: string): string | undefined {
  const value = data[field];
  return typeof value === 'string' ? value : undefined;
}

function withSteps(lead: LeadState): LeadState {
  const step = lead.touches.filter((touch) => !touch.warmUp).length;
  return { ...lead, step, leadStage: step === 0 ? 'to_contact' : 'contacted', nextStep: nextStep(step) };
}

function newLead(event: StoredEvent): LeadState {
  const { data } = event;
  return {
    leadId: leadIdOf(event.sequence),
    sequence: event.sequence,
    serviceLine: textOf(data, 'serviceLine') ?? '',
    source: textOf(data, 'source') ?? '',
    contactId: textOf(data, 'contactId') ?? null,
    addedAt: event.storedAt,
    touches: [],
    step: 0,
    leadStage: 'to_contact',
    nextStep: 1,
    followUp: null,
    status: 'open',
    dropReason: null,
    engagementId: null,
    notes: [],
    contactChanges: [],
    followUpChanges: [],
    createdInError: false,
  };
}

function stepLead(lead: LeadState, event: StoredEvent): LeadState {
  const { data } = event;
  switch (event.type) {
    case 'touch_added': {
      const followUp = textOf(data, 'followUp') ?? null;
      const touch: TouchState = {
        sequence: event.sequence,
        at: event.storedAt,
        channel: textOf(data, 'channel') ?? '',
        summary: textOf(data, 'summary') ?? '',
        warmUp: data.warmUp === true,
        followUp,
      };
      return withSteps({ ...lead, touches: [...lead.touches, touch], followUp: followUp ?? lead.followUp });
    }
    case 'follow_up_set': {
      const date = textOf(data, 'date') ?? '';
      return { ...lead, followUp: date, followUpChanges: [...lead.followUpChanges, { sequence: event.sequence, at: event.storedAt, date }] };
    }
    case 'lead_contact_changed': {
      const to = textOf(data, 'contactId') ?? '';
      const change: ContactChange = { sequence: event.sequence, at: event.storedAt, from: lead.contactId, to };
      return { ...lead, contactId: to, contactChanges: [...lead.contactChanges, change] };
    }
    case 'lead_note_added':
      return { ...lead, notes: [...lead.notes, { noteId: leadNoteId(event.sequence), text: textOf(data, 'text') ?? '', retired: false }] };
    case 'lead_note_retired':
      return { ...lead, notes: lead.notes.map((note) => (note.noteId === data.noteId ? { ...note, retired: true } : note)) };
    case 'lead_converted':
      return { ...lead, status: 'converted', engagementId: textOf(data, 'engagementId') ?? null };
    case 'lead_dropped':
      return { ...lead, status: 'dropped', dropReason: textOf(data, 'reason') ?? null };
    case 'lead_created_in_error':
      return { ...lead, createdInError: true };
    default:
      return lead;
  }
}

export function stepLeads(leads: readonly LeadState[], event: StoredEvent): LeadState[] {
  if (event.type === 'lead_added') return [...leads, newLead(event)];
  const target = event.data.leadId;
  if (typeof target !== 'string') return [...leads];
  return leads.map((lead) => (lead.leadId === target ? stepLead(lead, event) : lead));
}
