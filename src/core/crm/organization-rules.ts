import { invalidResult } from '../events/domain.ts';
import type { Invalid } from '../events/domain.ts';
import type { NewEvent } from '../events/validate-write.ts';
import { currentWebsites } from './lookups.ts';
import type { Context } from './rules.ts';
import type { OrganizationState } from './state.ts';
import { websiteDomain } from './website.ts';

function checkWebsite(state: OrganizationState, website: string, context: Context): Invalid | undefined {
  const field = `events[${String(context.index)}].data.website`;
  if (website === '') return state.website === null ? invalidResult(field, 'no_change') : undefined;
  const domain = websiteDomain(website);
  if (domain === undefined) return invalidResult(field, 'not_a_website');
  if (domain === state.domain) return invalidResult(field, 'no_change');
  return domainTaken(context.db, state.id, domain, field);
}

function domainTaken(db: Context['db'], organizationId: string, domain: string, field: string): Invalid | undefined {
  const remaining = [...currentWebsites(db)]
    .filter(([otherId, other]) => otherId !== organizationId && websiteDomain(other) === domain)
    .map(([otherId]) => otherId)
    .sort();
  return remaining.length > 0 ? invalidResult(field, 'domain_taken', { remaining }) : undefined;
}

export function checkDomainRestored(before: OrganizationState, after: OrganizationState, db: Context['db'], field: string): Invalid | undefined {
  if (after.createdInError || after.domain === null) return undefined;
  if (after.domain === before.domain && !before.createdInError) return undefined;
  return domainTaken(db, after.id, after.domain, field);
}

export function checkOrganizationEvent(state: OrganizationState, event: NewEvent, context: Context): Invalid | undefined {
  switch (event.type) {
    case 'website_set':
      return checkWebsite(state, typeof event.data.website === 'string' ? event.data.website : '', context);
    case 'do_not_contact_set':
      return state.doNotContact ? invalidResult('subject.id', 'no_change') : undefined;
    default:
      return undefined;
  }
}
