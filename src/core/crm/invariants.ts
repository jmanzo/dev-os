import type Database from 'better-sqlite3';
import { contactState, currentEngagementsOf, liveContactsOf, liveEngagementsOf, organizationState } from './lookups.ts';
import type { CrmRule } from './rules.ts';
import type { Channel, ContactState, EngagementState, OrganizationState, SubjectState } from './state.ts';

export type BrokenInvariant = { rule: CrmRule };

function duplicateChannel(channels: readonly Channel[]): boolean {
  const seen = new Set<string>();
  for (const channel of channels) {
    const key = JSON.stringify([channel.name, channel.value]);
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

function inMarkedOrganization(db: Database.Database, organizationId: string): boolean {
  return organizationState(db, organizationId)?.createdInError === true;
}

function engagementInvariant(state: EngagementState, db: Database.Database): BrokenInvariant | undefined {
  const linked = (contactId: string) => state.links.some((link) => link.contactId === contactId);
  if (state.tasks.some((task) => task.status === 'open' && task.waitingOn !== null && !linked(task.waitingOn))) return { rule: 'waiting_on_not_linked' };
  if (new Set(state.links.map((link) => link.contactId)).size !== state.links.length) return { rule: 'duplicate_link' };
  if (state.channels.length > 1) return { rule: 'main_channel_exists' };
  if (duplicateChannel(state.channels)) return { rule: 'duplicate_channel' };
  if (state.createdInError) return undefined;
  if (state.links.some((link) => contactState(db, link.contactId)?.createdInError === true)) return { rule: 'linked_contact_in_error' };
  if (inMarkedOrganization(db, state.organizationId)) return { rule: 'organization_in_error' };
  return undefined;
}

function contactInvariant(state: ContactState, db: Database.Database): BrokenInvariant | undefined {
  if (duplicateChannel(state.channels)) return { rule: 'duplicate_channel' };
  if (!state.createdInError) return inMarkedOrganization(db, state.organizationId) ? { rule: 'organization_in_error' } : undefined;
  return currentEngagementsOf(db, state.id).length > 0 ? { rule: 'is_linked' } : undefined;
}

function organizationInvariant(state: OrganizationState, db: Database.Database): BrokenInvariant | undefined {
  if (!state.createdInError) return undefined;
  return liveContactsOf(db, state.id).length + liveEngagementsOf(db, state.id).length > 0 ? { rule: 'has_records' } : undefined;
}

export function checkInvariants(subject: SubjectState, db: Database.Database): BrokenInvariant | undefined {
  switch (subject.kind) {
    case 'organization':
      return organizationInvariant(subject.state, db);
    case 'contact':
      return contactInvariant(subject.state, db);
    case 'engagement':
      return engagementInvariant(subject.state, db);
  }
}
