import type { Subject } from '../../src/core/events/index.ts';
import { appendNow, createContact, createEngagement, createOrganization, idOf, versionNow } from './crm-store.ts';
import type { DailyStore } from './crm-store.ts';
import { acceptedAny, callIntent } from './intents.ts';

let counter = 0;
export function nextKey(prefix = 'k-daily'): string {
  counter += 1;
  return `${prefix}-${String(counter)}`;
}

export type World = { store: DailyStore; organizationId: string };

export function makeWorld(store: DailyStore): World {
  return { store, organizationId: idOf(createOrganization(store.store, 'Northwind Example Co', nextKey('k-org'))) };
}

export function addContact(world: World, name: string, channels: { name: string; value: string; accessHint?: string }[] = []): string {
  const events = [
    { type: 'contact_created', data: { organizationId: world.organizationId, name } },
    ...channels.map((channel) => ({ type: 'channel_added', data: channel })),
  ];
  return idOf(world.store.store.append({ subject: { kind: 'contact' }, version: 0, idempotencyKey: nextKey('k-con'), events }));
}

export function addEngagement(world: World, name: string, options: { stage?: string; folder?: string; channels?: { name: string; value: string; accessHint?: string }[] } = {}): Subject {
  const { store } = world.store;
  const data: Record<string, unknown> = { organizationId: world.organizationId, name };
  if (options.stage !== undefined) data.stage = options.stage;
  if (options.folder !== undefined) data.folder = options.folder;
  const subject: Subject = { kind: 'engagement', id: idOf(createEngagement(store, data, nextKey('k-eng'))) };
  for (const channel of options.channels ?? []) appendNow(store, subject, nextKey('k-ch'), [{ type: 'channel_added', data: channel }]);
  return subject;
}

export function link(world: World, engagement: Subject, contactId: string, role = 'client'): void {
  const result = appendNow(world.store.store, engagement, nextKey('k-link'), [{ type: 'contact_linked', data: { contactId, engagementRole: role } }]);
  if (result.status !== 'accepted') throw new Error(JSON.stringify(result));
}

export function setStage(world: World, engagement: Subject, stage: string): void {
  const result = appendNow(world.store.store, engagement, nextKey('k-stage'), [{ type: 'stage_changed', data: { stage } }]);
  if (result.status !== 'accepted') throw new Error(JSON.stringify(result));
}

export function call(world: World, engagement: Subject, name: string, input: Record<string, unknown>) {
  return callIntent(world.store, name, { engagementId: engagement.id, version: versionNow(world.store.store, engagement), idempotencyKey: nextKey('k-call'), ...input });
}

export function addTask(world: World, engagement: Subject, input: Record<string, unknown>): string {
  const result = acceptedAny(call(world, engagement, 'add_task', input)) as { taskId?: string };
  return result.taskId ?? '';
}

export function addContactTo(world: World, engagement: Subject, name: string, channels: { name: string; value: string; accessHint?: string }[] = []): string {
  const contactId = addContact(world, name, channels);
  link(world, engagement, contactId);
  return contactId;
}

export function standupOf(store: DailyStore): Record<string, unknown> & { dayList: { taskId: string; level: number }[]; today: string; engagements: Record<string, unknown>[] } {
  const result = callIntent(store, 'standup', {});
  if (result.status !== 'ok') throw new Error(JSON.stringify(result));
  return result as never;
}

export { createContact };
