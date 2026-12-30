import { describe, expect } from 'vitest';
import { organizationState } from '../../../src/core/crm/lookups.ts';
import { appendNow, createOrganization, idOf, test } from '../../support/crm-store.ts';

const website = (value: string) => [{ type: 'website_set', data: { website: value } }];

describe('website_set gives an organization a website and a unique domain (R7)', () => {
  test('set, limits, domain taken, freed by created_in_error, no change, and clearing', ({ crmStore }) => {
    const { store, db } = crmStore;
    const acme = idOf(createOrganization(store, 'Acme Studio', 'k-org-1'));
    const other = idOf(createOrganization(store, 'Acme Norte', 'k-org-2'));
    const on = (id: string) => ({ kind: 'organization' as const, id });

    expect(appendNow(store, on(acme), 'k-w-1', website('https://www.acme.com/es'))).toMatchObject({ status: 'accepted' });
    expect(organizationState(db, acme)).toMatchObject({ website: 'https://www.acme.com/es', domain: 'acme.com' });

    expect(appendNow(store, on(other), 'k-w-2', website(`https://acme.com/${'a'.repeat(200)}`))).toMatchObject({ field: 'events[0].data.website', rule: 'too_long: 200' });
    expect(appendNow(store, on(other), 'k-w-3', website('acme'))).toMatchObject({ field: 'events[0].data.website', rule: 'not_a_website' });

    const before = crmStore.snapshot();
    expect(appendNow(store, on(other), 'k-w-4', website('www.ACME.com'))).toEqual({
      status: 'rejected',
      reason: 'invalid',
      field: 'events[0].data.website',
      rule: 'domain_taken',
      remaining: [acme],
    });
    expect(crmStore.snapshot()).toEqual(before);

    expect(appendNow(store, on(acme), 'k-w-5', website('acme.com/otra'))).toMatchObject({ field: 'events[0].data.website', rule: 'no_change' });
    expect(appendNow(store, on(acme), 'k-w-6', [{ type: 'created_in_error', data: { reason: 'duplicado' } }])).toMatchObject({ status: 'accepted' });
    expect(appendNow(store, on(other), 'k-w-7', website('www.ACME.com'))).toMatchObject({ status: 'accepted' });
    expect(organizationState(db, other)?.domain).toBe('acme.com');

    expect(appendNow(store, on(other), 'k-w-8', website(''))).toMatchObject({ status: 'accepted' });
    expect(organizationState(db, other)).toMatchObject({ website: null, domain: null });
  });
});

describe('a void moves a website back, unless its domain is taken', () => {
  test('voiding a website frees its domain', ({ crmStore }) => {
    const { store } = crmStore;
    const acme = { kind: 'organization' as const, id: idOf(createOrganization(store, 'Acme Studio', 'k-cor-acme')) };
    const other = { kind: 'organization' as const, id: idOf(createOrganization(store, 'Acme Norte', 'k-cor-norte')) };
    const set = appendNow(store, acme, 'k-cor-web', [{ type: 'website_set', data: { website: 'acme.example' } }]);
    expect(appendNow(store, other, 'k-cor-web-2', [{ type: 'website_set', data: { website: 'acme.example' } }])).toMatchObject({ rule: 'domain_taken' });
    appendNow(store, acme, 'k-cor-web-void', [{ type: 'event_voided', data: { reason: 'error' }, voids: set.status === 'accepted' ? (set.events[0]?.sequence ?? 0) : 0 }]);
    expect(appendNow(store, other, 'k-cor-web-3', [{ type: 'website_set', data: { website: 'acme.example' } }])).toMatchObject({ status: 'accepted' });
  });

  test('a void that brings back a domain another organization holds is domain_taken (FR-002)', ({ crmStore }) => {
    const { store } = crmStore;
    const acme = { kind: 'organization' as const, id: idOf(createOrganization(store, 'Acme Studio', 'k-dom-acme')) };
    const other = { kind: 'organization' as const, id: idOf(createOrganization(store, 'Acme Norte', 'k-dom-norte')) };
    const website = (value: string) => [{ type: 'website_set', data: { website: value } }];
    const sequenceIn = (result: ReturnType<typeof appendNow>) => (result.status === 'accepted' ? (result.events[0]?.sequence ?? 0) : 0);
    const voidOf = (sequence: number) => [{ type: 'event_voided', data: { reason: 'error' }, voids: sequence }];

    appendNow(store, acme, 'k-dom-1', website('acme.example'));
    const changed = appendNow(store, acme, 'k-dom-2', website('acme-new.example'));
    expect(appendNow(store, other, 'k-dom-3', website('www.acme.example'))).toMatchObject({ status: 'accepted' });
    let before = crmStore.snapshot();
    expect(appendNow(store, acme, 'k-dom-4', voidOf(sequenceIn(changed)))).toEqual({
      status: 'rejected',
      reason: 'invalid',
      field: 'events[0].voids',
      rule: 'domain_taken',
      remaining: [other.id],
    });
    expect(crmStore.snapshot()).toEqual(before);

    const cleared = appendNow(store, acme, 'k-dom-5', website(''));
    appendNow(store, other, 'k-dom-6', website('acme-new.example'));
    before = crmStore.snapshot();
    expect(appendNow(store, acme, 'k-dom-7', voidOf(sequenceIn(cleared)))).toMatchObject({ field: 'events[0].voids', rule: 'domain_taken', remaining: [other.id] });
    expect(crmStore.snapshot()).toEqual(before);

    const north = { kind: 'organization' as const, id: idOf(createOrganization(store, 'Northwind Example Co', 'k-dom-north')) };
    appendNow(store, north, 'k-dom-8', website('northwind.example'));
    const marked = appendNow(store, north, 'k-dom-9', [{ type: 'created_in_error', data: { reason: 'duplicado' } }]);
    const third = { kind: 'organization' as const, id: idOf(createOrganization(store, 'Northwind Otra', 'k-dom-third')) };
    expect(appendNow(store, third, 'k-dom-10', website('northwind.example'))).toMatchObject({ status: 'accepted' });
    before = crmStore.snapshot();
    expect(appendNow(store, north, 'k-dom-11', voidOf(sequenceIn(marked)))).toMatchObject({ field: 'events[0].voids', rule: 'domain_taken', remaining: [third.id] });
    expect(crmStore.snapshot()).toEqual(before);
  });
});
