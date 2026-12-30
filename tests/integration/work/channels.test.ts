import { describe, expect } from 'vitest';
import type { Subject } from '../../../src/core/events/index.ts';
import { appendNow, createEngagement, createOrganization, idOf, readState, test, versionNow } from '../../support/crm-store.ts';
import type { CrmStore } from '../../support/crm-store.ts';
import { acceptedBatch as accepted, callIntent } from '../../support/intents.ts';

const invalid = (field: string, rule: string) => ({ status: 'rejected', reason: 'invalid', field, rule });

function setUp(crmStore: CrmStore) {
  const { store } = crmStore;
  const organizationId = idOf(createOrganization(store, 'Northwind Example Co', 'k-chk-org'));
  const created = store.append({
    subject: { kind: 'contact' },
    version: 0,
    idempotencyKey: 'k-chk-con',
    events: [
      { type: 'contact_created', data: { organizationId, name: 'Ana Example' } },
      { type: 'channel_added', data: { name: 'whatsapp', value: '+1 555 0101', accessHint: 'Business phone' } },
      { type: 'channel_added', data: { name: 'email', value: 'ana@example.com' } },
    ],
  });
  if (created.status !== 'accepted') throw new Error(JSON.stringify(created));
  const contact: Subject = { kind: 'contact', id: idOf(created) };
  const [whatsapp, email] = created.events.slice(1).map((event) => `chn_${String(event.sequence)}`);
  const engagement: Subject = { kind: 'engagement', id: idOf(createEngagement(store, { organizationId, name: 'Store rebuild' }, 'k-chk-eng')) };
  const main = appendNow(store, engagement, 'k-chk-main', [
    { type: 'contact_linked', data: { contactId: contact.id, engagementRole: 'client' } },
    { type: 'channel_added', data: { name: 'slack', value: 'northwind' } },
  ]);
  const slack = `chn_${String(main.status === 'accepted' ? main.events[1]?.sequence : 0)}`;
  let counter = 0;
  const check = (entries: { subject: Subject; channelIds: string[]; version?: number }[]) => {
    counter += 1;
    return callIntent(crmStore, 'mark_channel_checked', {
      idempotencyKey: `k-chk-${String(counter)}`,
      checks: entries.map(({ subject, channelIds, version }) => ({ subject, version: version ?? versionNow(store, subject), channelIds })),
    });
  };
  const channel = (subject: Subject, channelId: string) => {
    type Read = { channelId: string; value: string; accessHint: string | null; lastChecked: string | null };
    const state = readState(crmStore.db, subject).state as { channels?: Read[]; mainChannel?: Read | null };
    return [...(state.channels ?? []), ...(state.mainChannel ? [state.mainChannel] : [])].find((entry) => entry.channelId === channelId);
  };
  const send = (subject: Subject, events: { type: string; data: Record<string, unknown>; voids?: number }[]) => {
    counter += 1;
    return appendNow(store, subject, `k-chk-ae-${String(counter)}`, events);
  };
  return { contact, engagement, whatsapp: whatsapp ?? '', email: email ?? '', slack, check, channel, send };
}

describe('mark channels as checked (US7)', () => {
  test('US7-1 and US7-3: one call over a contact channel and the main channel stores one check each', ({ crmStore }) => {
    const { contact, engagement, whatsapp, email, slack, check, channel } = setUp(crmStore);
    const result = accepted(check([
      { subject: contact, channelIds: [whatsapp] },
      { subject: engagement, channelIds: [slack] },
    ]));
    expect(result.events.map((event) => [event.type, event.data.channelId])).toEqual([
      ['channel_checked', whatsapp],
      ['channel_checked', slack],
    ]);
    expect(result).toMatchObject({ versions: [{ subject: contact }, { subject: engagement }] });
    expect(channel(contact, whatsapp)?.lastChecked).toBe(result.events[0]?.storedAt);
    expect(channel(engagement, slack)?.lastChecked).toBe(result.events[1]?.storedAt);
    expect(channel(contact, email)).toMatchObject({ lastChecked: null });
  });

  test('US7-2: one stale version rejects the call and changes nothing', ({ crmStore }) => {
    const { contact, engagement, whatsapp, slack, check, channel } = setUp(crmStore);
    const before = crmStore.snapshot();
    expect(
      check([
        { subject: contact, channelIds: [whatsapp] },
        { subject: engagement, channelIds: [slack], version: versionNow(crmStore.store, engagement) - 1 },
      ]),
    ).toMatchObject({ status: 'rejected', reason: 'stale', index: 1, subject: engagement });
    expect(crmStore.snapshot()).toEqual(before);
    expect(channel(contact, whatsapp)?.lastChecked).toBeNull();
  });

  test('US7-4: a retired, unknown or other subject channel is channel_not_found', ({ crmStore }) => {
    const { contact, engagement, whatsapp, email, slack, check, send } = setUp(crmStore);
    send(contact, [{ type: 'channel_retired', data: { channelId: email } }]);
    expect(check([{ subject: contact, channelIds: [email] }])).toEqual(invalid('checks[0].channelIds[0]', 'channel_not_found'));
    expect(check([{ subject: contact, channelIds: [whatsapp, 'chn_999'] }])).toEqual(invalid('checks[0].channelIds[1]', 'channel_not_found'));
    expect(check([{ subject: engagement, channelIds: [whatsapp] }])).toEqual(invalid('checks[0].channelIds[0]', 'channel_not_found'));
    expect(check([{ subject: contact, channelIds: [slack] }])).toEqual(invalid('checks[0].channelIds[0]', 'channel_not_found'));
  });

  test('US7-5: the access hint is set at creation, replaced by access_hint_set, and value stays', ({ crmStore }) => {
    const { contact, whatsapp, email, channel, send } = setUp(crmStore);
    expect(channel(contact, whatsapp)).toMatchObject({ accessHint: 'Business phone', value: '+1 555 0101' });
    expect(send(contact, [{ type: 'access_hint_set', data: { channelId: whatsapp, accessHint: 'Personal phone' } }])).toMatchObject({ status: 'accepted' });
    expect(channel(contact, whatsapp)).toMatchObject({ accessHint: 'Personal phone', value: '+1 555 0101' });
    expect(send(contact, [{ type: 'access_hint_set', data: { channelId: whatsapp, accessHint: 'Personal phone' } }])).toEqual(
      invalid('events[0].data.accessHint', 'no_change'),
    );
    send(contact, [{ type: 'channel_retired', data: { channelId: email } }]);
    expect(send(contact, [{ type: 'access_hint_set', data: { channelId: email, accessHint: 'Old' } }])).toEqual(invalid('events[0].data.channelId', 'channel_not_found'));
  });

  test('the same channel or subject twice is named_twice', ({ crmStore }) => {
    const { contact, whatsapp, email, check } = setUp(crmStore);
    expect(check([{ subject: contact, channelIds: [whatsapp, whatsapp] }])).toEqual(invalid('checks[0].channelIds[1]', 'named_twice'));
    expect(check([{ subject: contact, channelIds: [whatsapp] }, { subject: contact, channelIds: [email] }])).toEqual(invalid('checks[1].subject', 'named_twice'));
  });

  test('a void of the latest check falls back to the previous one', ({ crmStore }) => {
    const { contact, whatsapp, check, channel, send } = setUp(crmStore);
    const first = accepted(check([{ subject: contact, channelIds: [whatsapp] }]));
    const second = accepted(check([{ subject: contact, channelIds: [whatsapp] }]));
    expect(channel(contact, whatsapp)?.lastChecked).toBe(second.events[0]?.storedAt);
    send(contact, [{ type: 'event_voided', data: { reason: 'not checked' }, voids: second.events[0]?.sequence ?? 0 }]);
    expect(channel(contact, whatsapp)?.lastChecked).toBe(first.events[0]?.storedAt);
  });

  test('a contact created in error rejects the whole call', ({ crmStore }) => {
    const { contact, engagement, whatsapp, slack, check, send } = setUp(crmStore);
    send(engagement, [{ type: 'contact_unlinked', data: { contactId: contact.id } }]);
    send(contact, [{ type: 'created_in_error', data: { reason: 'duplicate' } }]);
    const before = crmStore.snapshot();
    expect(check([{ subject: engagement, channelIds: [slack] }, { subject: contact, channelIds: [whatsapp] }])).toEqual(invalid('checks[1].subject.id', 'created_in_error'));
    expect(crmStore.snapshot()).toEqual(before);
  });
});
