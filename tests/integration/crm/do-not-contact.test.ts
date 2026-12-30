import { describe, expect } from 'vitest';
import { appendNow, createEngagement, createOrganization, idOf, readState, test } from '../../support/crm-store.ts';
import { callIntent } from '../../support/intents.ts';

const mark = { type: 'do_not_contact_set', data: {} };

describe('do not contact is a mark on the organization', () => {
  test('set once, shown by search and the read, voided, and engagements do not change', ({ crmStore }) => {
    const { store, db } = crmStore;
    const organizationId = idOf(createOrganization(store, 'Acme Studio', 'k-org'));
    const subject = { kind: 'organization' as const, id: organizationId };
    const engagementId = idOf(createEngagement(store, { organizationId, name: 'Soporte', serviceLine: 'development' }, 'k-eng'));
    const brief = callIntent(crmStore, 'engagement_brief', { engagementId });

    const marked = appendNow(store, subject, 'k-dnc-1', [mark]);
    expect(marked).toMatchObject({ status: 'accepted' });
    expect(readState(db, subject).state).toMatchObject({ doNotContact: true });
    expect(callIntent(crmStore, 'search', { text: 'Acme Studio' })).toMatchObject({ candidates: [{ organizationId, doNotContact: true, openEngagements: [{ engagementId }] }] });
    expect(callIntent(crmStore, 'engagement_brief', { engagementId })).toEqual(brief);

    const before = crmStore.snapshot();
    expect(appendNow(store, subject, 'k-dnc-2', [mark])).toEqual({ status: 'rejected', reason: 'invalid', field: 'subject.id', rule: 'no_change' });
    expect(crmStore.snapshot()).toEqual(before);

    expect(appendNow(store, subject, 'k-dnc-3', [{ type: 'event_voided', data: { reason: 'error' }, voids: marked.status === 'accepted' ? marked.version : 0 }])).toMatchObject({ status: 'accepted' });
    expect(readState(db, subject).state).toMatchObject({ doNotContact: false });
  });
});
