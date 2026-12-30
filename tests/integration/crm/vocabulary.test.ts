import { describe, expect } from 'vitest';
import type { AppendResult } from '../../../src/core/events/index.ts';
import { appendNow, createContact, createEngagement, createOrganization, idOf, readState, test } from '../../support/crm-store.ts';
import type { CrmStore } from '../../support/crm-store.ts';

const nearMatch = (field: string, nearMatches: string[]) => ({ status: 'rejected', reason: 'invalid', field, rule: 'near_match', nearMatches });

function setUp(crmStore: CrmStore) {
  const org = idOf(createOrganization(crmStore.store, 'Northwind Example Co', 'k-vo-org'));
  const make = (data: Record<string, unknown>, key: string): AppendResult => createEngagement(crmStore.store, { organizationId: org, name: 'Store rebuild', ...data }, key);
  return { org, make };
}

describe('free-text vocabulary stays one word per thing (US8)', () => {
  test('a source is stored lowercase in the event and the row, and a retry returns the original', ({ crmStore }) => {
    const { make } = setUp(crmStore);
    const first = make({ source: 'Upwork' }, 'k-vo-1');
    expect(first).toMatchObject({ status: 'accepted', events: [{ data: { source: 'upwork' } }] });
    expect(crmStore.snapshot().engagement).toMatchObject([{ source: 'upwork' }]);
    expect(make({ source: 'Upwork' }, 'k-vo-1')).toEqual(first);
    expect(make({ source: 'UPWORK' }, 'k-vo-2')).toMatchObject({ status: 'accepted' });
  });

  test('a near match is rejected with its candidates until confirmed, and then becomes a candidate', ({ crmStore }) => {
    const { make } = setUp(crmStore);
    make({ source: 'upwork' }, 'k-vo-3');
    const before = crmStore.snapshot();
    expect(make({ source: 'up work' }, 'k-vo-4')).toEqual(nearMatch('events[0].data.source', ['upwork']));
    expect(crmStore.snapshot()).toEqual(before);
    expect(make({ source: 'up work', confirmNewSource: true }, 'k-vo-5')).toMatchObject({ status: 'accepted' });
    expect(make({ source: 'upwrok' }, 'k-vo-6')).toEqual(nearMatch('events[0].data.source', ['up work', 'upwork']));
  });

  test('service line is checked first, and a flag confirms only its own field', ({ crmStore }) => {
    const { make } = setUp(crmStore);
    make({ source: 'upwork', serviceLine: 'development' }, 'k-vo-7');
    const before = crmStore.snapshot();
    expect(make({ source: 'up work', serviceLine: 'developmnet', confirmNewSource: true }, 'k-vo-8')).toEqual(
      nearMatch('events[0].data.serviceLine', ['development']),
    );
    expect(make({ source: 'up work', serviceLine: 'developmnet', confirmNewServiceLine: true }, 'k-vo-9')).toEqual(
      nearMatch('events[0].data.source', ['upwork']),
    );
    expect(crmStore.snapshot()).toEqual(before);
    expect(make({ source: 'up work', serviceLine: 'developmnet', confirmNewSource: true, confirmNewServiceLine: true }, 'k-vo-10')).toMatchObject({
      status: 'accepted',
    });
  });

  test('a value with no near match needs no confirmation, and a source never matches a channel name', ({ crmStore }) => {
    const { org, make } = setUp(crmStore);
    const contact = { kind: 'contact', id: idOf(createContact(crmStore.store, org, 'Ana Example', 'k-vo-11')) } as const;
    appendNow(crmStore.store, contact, 'k-vo-12', [{ type: 'channel_added', data: { name: 'upwork', value: 'ana-example' } }]);
    expect(make({ source: 'up work' }, 'k-vo-13')).toMatchObject({ status: 'accepted' });
    expect(make({ source: 'linkedin' }, 'k-vo-14')).toMatchObject({ status: 'accepted' });
  });

  test('channel names are stored lowercase and near matches need confirmNew', ({ crmStore }) => {
    const { org } = setUp(crmStore);
    const contact = { kind: 'contact', id: idOf(createContact(crmStore.store, org, 'Ana Example', 'k-vo-15')) } as const;
    expect(appendNow(crmStore.store, contact, 'k-vo-16', [{ type: 'channel_added', data: { name: 'WhatsApp', value: '+1 555 0101' } }])).toMatchObject({
      status: 'accepted',
      events: [{ data: { name: 'whatsapp' } }],
    });
    expect(appendNow(crmStore.store, contact, 'k-vo-17', [{ type: 'channel_added', data: { name: 'whats app', value: '+1 555 0102' } }])).toEqual(
      nearMatch('events[0].data.name', ['whatsapp']),
    );
    expect(
      appendNow(crmStore.store, contact, 'k-vo-18', [{ type: 'channel_added', data: { name: 'whats app', value: '+1 555 0102', confirmNew: true } }]),
    ).toMatchObject({ status: 'accepted' });
    expect(appendNow(crmStore.store, contact, 'k-vo-19', [{ type: 'channel_added', data: { name: 'WHATSAPP', value: '+1 555 0101' } }])).toEqual({
      status: 'rejected',
      reason: 'invalid',
      field: 'events[0].data.value',
      rule: 'duplicate_channel',
    });
  });

  test('an empty service line or source on engagement_changed clears it', ({ crmStore }) => {
    const { make } = setUp(crmStore);
    const engagement = { kind: 'engagement', id: idOf(make({ source: 'upwork', serviceLine: 'cro' }, 'k-vo-20')) } as const;
    appendNow(crmStore.store, engagement, 'k-vo-21', [{ type: 'engagement_changed', data: { serviceLine: '', source: ' ' } }]);
    expect(readState(crmStore.db, engagement).state).toMatchObject({ serviceLine: null, source: null });
  });

  test('names and channel values are stored as given', ({ crmStore }) => {
    const { org } = setUp(crmStore);
    const contact = { kind: 'contact', id: idOf(createContact(crmStore.store, org, 'Ana Example', 'k-vo-22')) } as const;
    appendNow(crmStore.store, contact, 'k-vo-23', [{ type: 'channel_added', data: { name: 'email', value: 'Ana@Example.com' } }]);
    expect(crmStore.snapshot()).toMatchObject({
      organization: [{ name: 'Northwind Example Co' }],
      contact: [{ name: 'Ana Example' }],
      channel: [{ value: 'Ana@Example.com' }],
    });
  });

  test('a value only on a voided engagement_changed is not a candidate', ({ crmStore }) => {
    const { make } = setUp(crmStore);
    const engagement = { kind: 'engagement', id: idOf(make({}, 'k-vo-24')) } as const;
    const changed = appendNow(crmStore.store, engagement, 'k-vo-25', [{ type: 'engagement_changed', data: { source: 'upwork' } }]);
    if (changed.status !== 'accepted') throw new Error('expected accepted');
    expect(make({ source: 'up work' }, 'k-vo-26')).toEqual(nearMatch('events[0].data.source', ['upwork']));
    appendNow(crmStore.store, engagement, 'k-vo-27', [{ type: 'event_voided', data: { reason: 'mistake' }, voids: changed.version }]);
    expect(make({ source: 'up work' }, 'k-vo-28')).toMatchObject({ status: 'accepted' });
  });

  test('a value voided earlier in the same write is not a candidate, as it is not in a later write', ({ crmStore }) => {
    const { make } = setUp(crmStore);
    const engagement = { kind: 'engagement', id: idOf(make({}, 'k-vo-40')) } as const;
    const changed = appendNow(crmStore.store, engagement, 'k-vo-41', [{ type: 'engagement_changed', data: { source: 'fiverr', serviceLine: 'development' } }]);
    if (changed.status !== 'accepted') throw new Error('expected accepted');
    const result = appendNow(crmStore.store, engagement, 'k-vo-42', [
      { type: 'event_voided', data: { reason: 'mistake' }, voids: changed.version },
      { type: 'engagement_changed', data: { source: 'fiver', serviceLine: 'developmnet' } },
    ]);
    expect(result).toMatchObject({ status: 'accepted' });
    expect(readState(crmStore.db, engagement).state).toMatchObject({ source: 'fiver', serviceLine: 'developmnet' });
  });

  test('a value voided in the same write stays a candidate when a row still holds it', ({ crmStore }) => {
    const { make } = setUp(crmStore);
    make({ source: 'fiverr' }, 'k-vo-43');
    const engagement = { kind: 'engagement', id: idOf(make({}, 'k-vo-44')) } as const;
    const changed = appendNow(crmStore.store, engagement, 'k-vo-45', [{ type: 'engagement_changed', data: { source: 'fiverr' } }]);
    if (changed.status !== 'accepted') throw new Error('expected accepted');
    const result = appendNow(crmStore.store, engagement, 'k-vo-46', [
      { type: 'event_voided', data: { reason: 'mistake' }, voids: changed.version },
      { type: 'engagement_changed', data: { source: 'fiver' } },
    ]);
    expect(result).toEqual(nearMatch('events[1].data.source', ['fiverr']));
  });

  test('a channel name on a row stays a candidate after its channel_added is voided', ({ crmStore }) => {
    const { org } = setUp(crmStore);
    const contact = { kind: 'contact', id: idOf(createContact(crmStore.store, org, 'Ana Example', 'k-vo-29')) } as const;
    const added = appendNow(crmStore.store, contact, 'k-vo-30', [{ type: 'channel_added', data: { name: 'whatsapp', value: '+1 555 0103' } }]);
    if (added.status !== 'accepted') throw new Error('expected accepted');
    appendNow(crmStore.store, contact, 'k-vo-31', [{ type: 'event_voided', data: { reason: 'mistake' }, voids: added.version }]);
    expect(appendNow(crmStore.store, contact, 'k-vo-32', [{ type: 'channel_added', data: { name: 'whats app', value: '+1 555 0104' } }])).toEqual(
      nearMatch('events[0].data.name', ['whatsapp']),
    );
  });

  test('a value from an earlier event in the same write is a candidate, as if sent alone (SC-003)', ({ crmStore }) => {
    const { org, make } = setUp(crmStore);
    const before = crmStore.snapshot();
    const contact = crmStore.store.append({
      subject: { kind: 'contact' },
      version: 0,
      idempotencyKey: 'k-vo-33',
      events: [
        { type: 'contact_created', data: { organizationId: org, name: 'Ana Example' } },
        { type: 'channel_added', data: { name: 'linkedin', value: 'ana-example' } },
        { type: 'channel_added', data: { name: 'linked-in', value: 'ana-example-2' } },
      ],
    });
    expect(contact).toEqual(nearMatch('events[2].data.name', ['linkedin']));
    expect(crmStore.snapshot()).toEqual(before);
    const engagement = { kind: 'engagement', id: idOf(make({}, 'k-vo-34')) } as const;
    expect(
      appendNow(crmStore.store, engagement, 'k-vo-35', [
        { type: 'engagement_changed', data: { serviceLine: 'Development' } },
        { type: 'engagement_changed', data: { serviceLine: 'developmnet' } },
      ]),
    ).toEqual(nearMatch('events[1].data.serviceLine', ['development']));
  });
});
