import { describe, expect } from 'vitest';
import { bogota } from '../../support/clock.ts';
import { appendNow, test, versionNow } from '../../support/crm-store.ts';
import { addContact, addContactTo, addEngagement, addTask, call, link, makeWorld, nextKey, standupOf } from '../../support/daily-setup.ts';
import { acceptedAny, callIntent } from '../../support/intents.ts';

type Group = { kind: string; id: string; version: number; channels: { channelId: string; name: string; value: string; lastChecked?: string; accessHint?: string }[] };
const groupsOf = (block: Record<string, unknown> | undefined): Group[] => ((block?.channels as Group[] | undefined) ?? []);

describe('channels to check, grouped by owner (US5)', () => {
  test('US5-1: the main channel and the channels of linked contacts, with owner, version, last check and hint', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Cliente Activo', { stage: 'active', channels: [{ name: 'slack', value: '#cliente', accessHint: 'Espacio de trabajo del cliente' }] });
    const ana = addContactTo(world, engagement, 'Ana Example', [{ name: 'whatsapp', value: '+1 555 0101' }, { name: 'email', value: 'ana@example.com', accessHint: 'Bandeja personal' }]);
    const groups = groupsOf(standupOf(dailyStore).engagements[0]);
    expect(groups.map((group) => [group.kind, group.id])).toEqual([
      ['engagement', engagement.id],
      ['contact', ana],
    ]);
    expect(groups[0]).toMatchObject({ version: versionNow(dailyStore.store, engagement), channels: [{ name: 'slack', value: '#cliente', accessHint: 'Espacio de trabajo del cliente' }] });
    expect(groups[0]?.channels[0]).not.toHaveProperty('lastChecked');
    expect(groups[1]).toMatchObject({ version: versionNow(dailyStore.store, { kind: 'contact', id: ana }) });
    expect(groups[1]?.channels.map((channel) => channel.value)).toEqual(['+1 555 0101', 'ana@example.com']);
  });

  test('US5-2: a contact linked to two open engagements lists its channels once, in the first block', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const first = addEngagement(world, 'Primero Activo', { stage: 'active' });
    const second = addEngagement(world, 'Segundo Activo', { stage: 'active' });
    addTask(world, first, { title: 'Hoy', dueDate: '2026-11-25' });
    const shared = addContact(world, 'Ana Example', [{ name: 'email', value: 'ana@example.com' }]);
    link(world, first, shared);
    link(world, second, shared);
    const [one, two] = standupOf(dailyStore).engagements;
    expect(groupsOf(one).map((group) => group.id)).toEqual([shared]);
    expect(groupsOf(two)).toEqual([]);
    expect((one as { engagementId: string }).engagementId).toBe(first.id);
  });

  test('US5-3: an unlinked contact and a retired channel are not listed', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Cliente Activo', { stage: 'active' });
    const ana = addContactTo(world, engagement, 'Ana Example', [{ name: 'email', value: 'ana@example.com' }, { name: 'whatsapp', value: '+1 555 0102' }]);
    addContact(world, 'Ben Suelto', [{ name: 'email', value: 'ben@example.com' }]);
    const contact = { kind: 'contact' as const, id: ana };
    const retired = dailyStore.store.read(contact).events.find((event) => event.type === 'channel_added');
    appendNow(dailyStore.store, contact, nextKey(), [{ type: 'channel_retired', data: { channelId: `chn_${String(retired?.sequence)}` } }]);
    const text = JSON.stringify(standupOf(dailyStore));
    expect(text).not.toContain('ben@example.com');
    expect(text).not.toContain('ana@example.com');
    expect(text).toContain('+1 555 0102');
  });

  test('a contact linked only to an identified or paused engagement contributes no channel', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const paused = addEngagement(world, 'Pausado', { stage: 'paused' });
    addContactTo(world, paused, 'Ana Example', [{ name: 'email', value: 'ana@example.com' }]);
    expect(JSON.stringify(standupOf(dailyStore))).not.toContain('ana@example.com');
  });

  test('US5-4 and SC-005: marking two of three channels returns the day list with a new task, and the third as unchecked', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Cliente Activo', { stage: 'active', channels: [{ name: 'slack', value: '#cliente' }] });
    const ana = addContactTo(world, engagement, 'Ana Example', [{ name: 'email', value: 'ana@example.com' }]);
    const ben = addContactTo(world, engagement, 'Ben Example', [{ name: 'whatsapp', value: '+1 555 0103' }]);
    const groups = groupsOf(standupOf(dailyStore).engagements[0]);
    expect(groups).toHaveLength(3);
    const newTask = addTask(world, engagement, { title: 'Llegó una petición', dueDate: '2026-11-25', estimate: 20 });
    const checks = groups.slice(0, 2).map((group) => ({ subject: { kind: group.kind, id: group.id }, version: group.kind === 'engagement' ? versionNow(dailyStore.store, engagement) : group.version, channelIds: group.channels.map((channel) => channel.channelId) }));
    const result = acceptedAny(callIntent(dailyStore, 'mark_channel_checked', { idempotencyKey: 'k-ch-1', checks })) as unknown as {
      events: unknown[];
      versions: unknown[];
      dayList: { taskId: string }[];
      total: { estimate: number };
      unchecked: Group[];
    };
    expect(result.events).toHaveLength(2);
    expect(result.versions).toHaveLength(2);
    expect(result.dayList.map((entry) => entry.taskId)).toContain(newTask);
    expect(result.total).toEqual({ estimate: 20 });
    expect(result.unchecked.map((group) => group.id)).toEqual([ben]);
    expect(ana).not.toBe(ben);
  });

  test('marking every listed channel leaves out unchecked', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Cliente Activo', { stage: 'active', channels: [{ name: 'slack', value: '#cliente' }] });
    const groups = groupsOf(standupOf(dailyStore).engagements[0]);
    const checks = groups.map((group) => ({ subject: { kind: group.kind, id: group.id }, version: group.version, channelIds: group.channels.map((channel) => channel.channelId) }));
    const result = acceptedAny(callIntent(dailyStore, 'mark_channel_checked', { idempotencyKey: 'k-ch-2', checks })) as unknown as Record<string, unknown>;
    expect(result).not.toHaveProperty('unchecked');
    expect(result.dayList).toEqual([]);
    expect(result).not.toHaveProperty('total');
    expect(engagement.id).toBeTruthy();
  });

  test('US5-5: the next day, a channel that was not marked keeps its last check', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Cliente Activo', { stage: 'active', channels: [{ name: 'slack', value: '#cliente' }] });
    const ana = addContactTo(world, engagement, 'Ana Example', [{ name: 'email', value: 'ana@example.com' }]);
    const groups = groupsOf(standupOf(dailyStore).engagements[0]);
    const main = groups[0];
    acceptedAny(
      callIntent(dailyStore, 'mark_channel_checked', {
        idempotencyKey: 'k-ch-3',
        checks: [{ subject: { kind: 'engagement', id: engagement.id }, version: main?.version ?? 0, channelIds: main?.channels.map((channel) => channel.channelId) ?? [] }],
      }),
    );
    dailyStore.clock.set(bogota('2026-11-26'));
    const next = groupsOf(standupOf(dailyStore).engagements[0]);
    expect(next[0]?.channels[0]?.lastChecked).toBeDefined();
    expect(next[1]).toMatchObject({ id: ana });
    expect(next[1]?.channels[0]).not.toHaveProperty('lastChecked');
  });

  test('R11: a retry returns the same events and versions, with a day list that shows a task added in between', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Cliente Activo', { stage: 'active', channels: [{ name: 'slack', value: '#cliente' }] });
    const groups = groupsOf(standupOf(dailyStore).engagements[0]);
    const input = { idempotencyKey: 'k-ch-4', checks: groups.map((group) => ({ subject: { kind: group.kind, id: group.id }, version: group.version, channelIds: group.channels.map((channel) => channel.channelId) })) };
    const first = acceptedAny(callIntent(dailyStore, 'mark_channel_checked', input)) as unknown as { events: unknown[]; versions: unknown[]; dayList: unknown[] };
    const taskId = addTask(world, engagement, { title: 'Después', dueDate: '2026-11-25' });
    const retry = acceptedAny(callIntent(dailyStore, 'mark_channel_checked', input)) as unknown as { events: unknown[]; versions: unknown[]; dayList: { taskId: string }[] };
    expect(retry.events).toEqual(first.events);
    expect(retry.versions).toEqual(first.versions);
    expect(first.dayList).toEqual([]);
    expect(retry.dayList.map((entry) => entry.taskId)).toEqual([taskId]);
    expect(call(world, engagement, 'add_log_entry', { text: 'x' }).status).toBe('accepted');
  });
});
