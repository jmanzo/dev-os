import { describe, expect } from 'vitest';
import type { AppendResult } from '../../../src/core/events/index.ts';
import { appendNow, createContact, createEngagement, createOrganization, idOf, readState, test, versionNow } from '../../support/crm-store.ts';
import type { CrmStore } from '../../support/crm-store.ts';

const invalid = (field: string, rule: string) => ({ status: 'rejected', reason: 'invalid', field, rule });
const add = (name: string, value: string) => ({ type: 'channel_added', data: { name, value } });
const change = (channelId: string, value: string) => ({ type: 'channel_changed', data: { channelId, value } });
const retire = (channelId: string) => ({ type: 'channel_retired', data: { channelId } });

function channelOf(result: AppendResult, index = 0): string {
  if (result.status !== 'accepted') throw new Error(`expected accepted, got ${JSON.stringify(result)}`);
  const event = result.events[index];
  if (!event) throw new Error('no event');
  return `chn_${String(event.sequence)}`;
}

function setUp(crmStore: CrmStore) {
  const org = idOf(createOrganization(crmStore.store, 'Northwind Example Co', 'k-ch-org'));
  const contact = { kind: 'contact', id: idOf(createContact(crmStore.store, org, 'Ana Example', 'k-ch-con')) } as const;
  const engagement = { kind: 'engagement', id: idOf(createEngagement(crmStore.store, { organizationId: org, name: 'Store rebuild' }, 'k-ch-eng')) } as const;
  return { org, contact, engagement };
}

describe('channels for people and the engagement main channel (US7)', () => {
  test('a contact channel gets a row and shows on the read', ({ crmStore }) => {
    const { contact } = setUp(crmStore);
    const before = versionNow(crmStore.store, contact);
    const id = channelOf(appendNow(crmStore.store, contact, 'k-ch-1', [add('email', 'ana@example.com')]));
    expect(versionNow(crmStore.store, contact)).toBeGreaterThan(before);
    expect(crmStore.snapshot().channel).toEqual([
      { id, created_by: Number(id.slice(4)), contact_id: contact.id, engagement_id: null, name: 'email', value: 'ana@example.com', access_hint: null },
    ]);
    expect(readState(crmStore.db, contact).state).toMatchObject({ channels: [{ channelId: id, name: 'email', value: 'ana@example.com' }] });
  });

  test('an engagement has one main channel; a second is main_channel_exists; retire and add in one write replaces it', ({ crmStore }) => {
    const { engagement } = setUp(crmStore);
    const first = channelOf(appendNow(crmStore.store, engagement, 'k-ch-2', [add('slack', 'northwind-store')]));
    expect(readState(crmStore.db, engagement).state).toMatchObject({ mainChannel: { channelId: first, name: 'slack', value: 'northwind-store' } });
    expect(appendNow(crmStore.store, engagement, 'k-ch-3', [add('email', 'team@example.com')])).toEqual(
      invalid('events[0].data.name', 'main_channel_exists'),
    );
    const replaced = appendNow(crmStore.store, engagement, 'k-ch-4', [retire(first), add('email', 'team@example.com')]);
    const second = channelOf(replaced, 1);
    expect(readState(crmStore.db, engagement).state).toMatchObject({ mainChannel: { channelId: second, name: 'email' } });
    expect(crmStore.store.read(engagement).events.filter((event) => event.type.startsWith('channel_')).map((event) => event.type)).toEqual([
      'channel_added',
      'channel_retired',
      'channel_added',
    ]);
  });

  test('a changed value shows on the read while the row keeps the original', ({ crmStore }) => {
    const { contact } = setUp(crmStore);
    const id = channelOf(appendNow(crmStore.store, contact, 'k-ch-5', [add('whatsapp', '+1 555 0101')]));
    appendNow(crmStore.store, contact, 'k-ch-6', [change(id, '+1 555 0102')]);
    expect(readState(crmStore.db, contact).state).toMatchObject({ channels: [{ channelId: id, value: '+1 555 0102' }] });
    expect(crmStore.snapshot().channel).toMatchObject([{ id, value: '+1 555 0101' }]);
    expect(appendNow(crmStore.store, contact, 'k-ch-7', [change(id, '+1 555 0102')])).toEqual(invalid('events[0].data.value', 'no_change'));
    expect(appendNow(crmStore.store, contact, 'k-ch-8', [change(id, '')])).toEqual(invalid('events[0].data.value', 'empty'));
    expect(appendNow(crmStore.store, contact, 'k-ch-9', [add('', 'x')])).toEqual(invalid('events[0].data.name', 'empty'));
  });

  test('a retired channel drops from the read, stays in history, and cannot change', ({ crmStore }) => {
    const { contact, engagement } = setUp(crmStore);
    const id = channelOf(appendNow(crmStore.store, contact, 'k-ch-10', [add('email', 'ana@example.com')]));
    appendNow(crmStore.store, contact, 'k-ch-11', [retire(id)]);
    expect(readState(crmStore.db, contact).state).toMatchObject({ channels: [] });
    expect(crmStore.store.read(contact).events.map((event) => event.type)).toContain('channel_added');
    expect(appendNow(crmStore.store, contact, 'k-ch-12', [change(id, 'x@example.com')])).toEqual(invalid('events[0].data.channelId', 'channel_not_found'));
    expect(appendNow(crmStore.store, contact, 'k-ch-13', [retire(id)])).toEqual(invalid('events[0].data.channelId', 'channel_not_found'));
    const other = channelOf(appendNow(crmStore.store, engagement, 'k-ch-14', [add('slack', 'northwind')]));
    expect(appendNow(crmStore.store, contact, 'k-ch-15', [change(other, 'x')])).toEqual(invalid('events[0].data.channelId', 'channel_not_found'));
  });

  test('the same name and value is duplicate_channel; the same name with another value is fine; values keep their case', ({ crmStore }) => {
    const { contact } = setUp(crmStore);
    appendNow(crmStore.store, contact, 'k-ch-16', [add('email', 'Ana@Example.com')]);
    expect(appendNow(crmStore.store, contact, 'k-ch-17', [add('email', 'Ana@Example.com')])).toEqual(invalid('events[0].data.value', 'duplicate_channel'));
    expect(appendNow(crmStore.store, contact, 'k-ch-18', [add('email', 'ana.b@example.com')])).toMatchObject({ status: 'accepted' });
    expect(readState(crmStore.db, contact).state).toMatchObject({ channels: [{ value: 'Ana@Example.com' }, { value: 'ana.b@example.com' }] });
  });

  test('changing a value to that of another current channel with the same name is duplicate_channel', ({ crmStore }) => {
    const { contact } = setUp(crmStore);
    const first = channelOf(appendNow(crmStore.store, contact, 'k-ch-22', [add('email', 'ana@example.com')]));
    const second = channelOf(appendNow(crmStore.store, contact, 'k-ch-23', [add('email', 'ana.b@example.com')]));
    const before = crmStore.snapshot();
    expect(appendNow(crmStore.store, contact, 'k-ch-24', [change(second, 'ana@example.com')])).toEqual(invalid('events[0].data.value', 'duplicate_channel'));
    expect(crmStore.snapshot()).toEqual(before);
    const phone = channelOf(appendNow(crmStore.store, contact, 'k-ch-25', [add('phone', '+1 555 0101')]));
    expect(appendNow(crmStore.store, contact, 'k-ch-26', [change(phone, 'ana@example.com')])).toMatchObject({ status: 'accepted' });
    expect(appendNow(crmStore.store, contact, 'k-ch-27', [retire(first), change(second, 'ana@example.com')])).toMatchObject({ status: 'accepted' });
  });

  test('a contact that moves keeps its channels', ({ crmStore }) => {
    const { contact } = setUp(crmStore);
    const other = idOf(createOrganization(crmStore.store, 'Contoso Example Co', 'k-ch-19'));
    appendNow(crmStore.store, contact, 'k-ch-20', [add('email', 'ana@example.com')]);
    appendNow(crmStore.store, contact, 'k-ch-21', [{ type: 'contact_changed', data: { organizationId: other } }]);
    expect(readState(crmStore.db, contact).state).toMatchObject({ organizationId: other, channels: [{ name: 'email', value: 'ana@example.com' }] });
  });
});
