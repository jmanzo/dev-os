import { describe, expect } from 'vitest';
import { engagementState } from '../../../src/core/crm/lookups.ts';
import type { AppendResult } from '../../../src/core/events/index.ts';
import { bogota } from '../../support/clock.ts';
import { appendNow, appendTo, createContact, createEngagement, createOrganization, idOf, readState, test } from '../../support/crm-store.ts';
import type { CrmStore } from '../../support/crm-store.ts';

const invalid = (field: string, rule: string) => ({ status: 'rejected', reason: 'invalid', field, rule });
const stage = (value: string) => ({ type: 'stage_changed', data: { stage: value } });
const voidOf = (sequence: number) => ({ type: 'event_voided', data: { reason: 'mistake' }, voids: sequence });

function sequenceOf(result: AppendResult): number {
  if (result.status !== 'accepted') throw new Error(`expected accepted, got ${JSON.stringify(result)}`);
  return result.version;
}

function engagementIn(crmStore: CrmStore) {
  const org = idOf(createOrganization(crmStore.store, 'Northwind Example Co', 'k-cs-org'));
  const id = idOf(createEngagement(crmStore.store, { organizationId: org, name: 'Store rebuild' }, 'k-cs-eng'));
  return { org, subject: { kind: 'engagement', id } as const };
}

describe('state is computed from events, voids included (US3)', () => {
  test('voiding the proposal change shows contacted again, and the voided event stays visible', ({ crmStore }) => {
    const { subject } = engagementIn(crmStore);
    appendNow(crmStore.store, subject, 'k-cs-1', [stage('contacted')]);
    const proposal = sequenceOf(appendNow(crmStore.store, subject, 'k-cs-2', [stage('proposal')]));
    expect(appendNow(crmStore.store, subject, 'k-cs-3', [voidOf(proposal)])).toMatchObject({ status: 'accepted' });
    expect(readState(crmStore.db, subject).state).toMatchObject({ stage: 'contacted' });
    expect(crmStore.store.read(subject).events.find((event) => event.sequence === proposal)).toMatchObject({ voidedBy: proposal + 1 });
  });

  test('a creation event cannot be voided', ({ crmStore }) => {
    const { subject } = engagementIn(crmStore);
    const created = crmStore.store.read(subject).events[0]?.sequence ?? 0;
    const before = crmStore.snapshot();
    expect(appendNow(crmStore.store, subject, 'k-cs-4', [voidOf(created)])).toEqual(invalid('events[0].voids', 'creation_not_voidable'));
    expect(crmStore.snapshot()).toEqual(before);
  });

  test('a void that leaves an open task waiting on an unlinked contact is waiting_on_not_linked, and stores nothing', ({ crmStore }) => {
    const { org, subject } = engagementIn(crmStore);
    const contact = idOf(createContact(crmStore.store, org, 'Ana Example', 'k-cs-12'));
    const link = sequenceOf(appendNow(crmStore.store, subject, 'k-cs-13', [{ type: 'contact_linked', data: { contactId: contact, engagementRole: 'client' } }]));
    appendNow(crmStore.store, subject, 'k-cs-14', [{ type: 'task_added', data: { title: 'Get the logo', waitingOn: contact } }]);
    const before = crmStore.snapshot();
    expect(appendNow(crmStore.store, subject, 'k-cs-15', [voidOf(link)])).toEqual(invalid('events[0].voids', 'waiting_on_not_linked'));
    expect(crmStore.snapshot()).toEqual(before);
  });

  test('voiding the middle change of contacted, proposal, contacted is accepted', ({ crmStore }) => {
    const { subject } = engagementIn(crmStore);
    appendNow(crmStore.store, subject, 'k-cs-5', [stage('contacted')]);
    const proposal = sequenceOf(appendNow(crmStore.store, subject, 'k-cs-6', [stage('proposal')]));
    appendNow(crmStore.store, subject, 'k-cs-7', [stage('contacted')]);
    expect(appendNow(crmStore.store, subject, 'k-cs-8', [voidOf(proposal)])).toMatchObject({ status: 'accepted' });
    expect(readState(crmStore.db, subject).state).toMatchObject({ stage: 'contacted' });
  });

  test('a write citing the version a read returned is accepted; an older one is stale', ({ crmStore }) => {
    const { subject } = engagementIn(crmStore);
    const old = readState(crmStore.db, subject).version;
    appendNow(crmStore.store, subject, 'k-cs-9', [stage('contacted')]);
    const { version } = readState(crmStore.db, subject);
    expect(appendTo(crmStore.store, subject, version, 'k-cs-10', [stage('proposal')])).toMatchObject({ status: 'accepted' });
    expect(appendTo(crmStore.store, subject, old, 'k-cs-11', [stage('paused')])).toMatchObject({ status: 'rejected', reason: 'stale' });
  });
});

describe('computed engagement fields for the acquisition report (R7)', () => {
  test('recordedAt, becameActiveAt and givenContractDate follow the events in effect', ({ dailyStore }) => {
    const { store, db, clock } = dailyStore;
    clock.set(bogota('2026-06-10'));
    const org = idOf(createOrganization(store, 'Northwind Example Co', 'k-cf-org'));
    const id = idOf(createEngagement(store, { organizationId: org, name: 'Store rebuild', stage: 'contacted' }, 'k-cf-eng'));
    const subject = { kind: 'engagement', id } as const;
    expect(engagementState(db, id)).toMatchObject({ recordedAt: bogota('2026-06-10'), becameActiveAt: null, givenContractDate: null });
    clock.set(bogota('2026-08-12'));
    const active = sequenceOf(appendNow(store, subject, 'k-cf-1', [stage('active')]));
    clock.set(bogota('2026-09-01'));
    appendNow(store, subject, 'k-cf-2', [stage('paused')]);
    clock.set(bogota('2026-09-15'));
    appendNow(store, subject, 'k-cf-3', [stage('active')]);
    expect(engagementState(db, id)).toMatchObject({ recordedAt: bogota('2026-06-10'), becameActiveAt: bogota('2026-08-12'), givenContractDate: null });
    appendNow(store, subject, 'k-cf-4', [voidOf(active)]);
    expect(engagementState(db, id)?.becameActiveAt).toBe(bogota('2026-09-15'));
  });

  test('an engagement created active became active when it was created', ({ dailyStore }) => {
    const { store, db, clock } = dailyStore;
    clock.set(bogota('2026-07-01'));
    const org = idOf(createOrganization(store, 'Northwind Example Co', 'k-cf-org2'));
    const id = idOf(createEngagement(store, { organizationId: org, name: 'Retainer', stage: 'active' }, 'k-cf-eng2'));
    expect(engagementState(db, id)).toMatchObject({ recordedAt: bogota('2026-07-01'), becameActiveAt: bogota('2026-07-01') });
  });

  test('voiding the only change to active leaves no becameActiveAt', ({ dailyStore }) => {
    const { store, db } = dailyStore;
    const org = idOf(createOrganization(store, 'Northwind Example Co', 'k-cf-org3'));
    const id = idOf(createEngagement(store, { organizationId: org, name: 'Store rebuild' }, 'k-cf-eng3'));
    const subject = { kind: 'engagement', id } as const;
    const active = sequenceOf(appendNow(store, subject, 'k-cf-5', [stage('active')]));
    expect(engagementState(db, id)?.becameActiveAt).not.toBeNull();
    appendNow(store, subject, 'k-cf-6', [voidOf(active)]);
    expect(engagementState(db, id)?.becameActiveAt).toBeNull();
  });
});
