import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EventStore, NewEvent } from '../../src/core/events/index.ts';
import { create, idOf } from './crm-store.ts';

const fixtures = fileURLToPath(new URL('../../fixtures', import.meta.url));

type Organization = { id: string; name: string };
type Contact = { id: string; organization_id: string; name: string; channels?: { name: string; value: string }[] };
type Engagement = { id: string; organization_id: string; name: string; engagement_type: string };
type Link = { engagement_id: string; contact_id: string; engagement_role: string };
type Task = { id: string; engagement_id: string; title: string; due_date?: string; deadline?: boolean };
type Note = { id: string; engagement_id: string; note_kind: string; text: string };

function readFixture<T>(name: string): T[] {
  return JSON.parse(readFileSync(join(fixtures, `${name}.json`), 'utf8')) as T[];
}

export function loadFixtures(store: EventStore, options: { withLinks?: boolean } = {}): Map<string, string> {
  const ids = new Map<string, string>();
  const idFor = (alias: string): string => {
    const id = ids.get(alias);
    if (id === undefined) throw new Error(`unknown fixture alias ${alias}`);
    return id;
  };
  for (const organization of readFixture<Organization>('organization')) {
    ids.set(organization.id, idOf(create(store, 'organization', `k-fixture-${organization.id}`, [{ type: 'organization_created', data: { name: organization.name } }])));
  }
  for (const contact of readFixture<Contact>('contact')) {
    const events: NewEvent[] = [
      { type: 'contact_created', data: { organizationId: idFor(contact.organization_id), name: contact.name } },
      ...(contact.channels ?? []).map((channel) => ({ type: 'channel_added', data: { name: channel.name, value: channel.value } })),
    ];
    ids.set(contact.id, idOf(create(store, 'contact', `k-fixture-${contact.id}`, events)));
  }
  for (const engagement of readFixture<Engagement>('engagement')) {
    const data = { organizationId: idFor(engagement.organization_id), name: engagement.name, engagementType: engagement.engagement_type };
    ids.set(engagement.id, idOf(create(store, 'engagement', `k-fixture-${engagement.id}`, [{ type: 'engagement_created', data }])));
  }
  if (options.withLinks ?? true) {
    for (const link of readFixture<Link>('engagement_contact')) {
      const subject = { kind: 'engagement' as const, id: idFor(link.engagement_id) };
      const result = store.append({
        subject,
        version: store.read(subject).version,
        idempotencyKey: `k-fixture-${link.engagement_id}-${link.contact_id}`,
        events: [{ type: 'contact_linked', data: { contactId: idFor(link.contact_id), engagementRole: link.engagement_role } }],
      });
      if (result.status !== 'accepted') throw new Error(`fixture link refused: ${JSON.stringify(result)}`);
    }
  }
  const onEngagement = (alias: string, key: string, event: NewEvent): string => {
    const subject = { kind: 'engagement' as const, id: idFor(alias) };
    const result = store.append({ subject, version: store.read(subject).version, idempotencyKey: key, events: [event] });
    if (result.status !== 'accepted') throw new Error(`fixture refused: ${JSON.stringify(result)}`);
    return String(result.events[0]?.sequence);
  };
  for (const task of readFixture<Task>('task')) {
    const data = { title: task.title, ...(task.due_date === undefined ? {} : { dueDate: task.due_date }), ...(task.deadline === undefined ? {} : { deadline: task.deadline }) };
    ids.set(task.id, `tsk_${onEngagement(task.engagement_id, `k-fixture-${task.id}`, { type: 'task_added', data })}`);
  }
  for (const note of readFixture<Note>('note')) {
    ids.set(note.id, `nte_${onEngagement(note.engagement_id, `k-fixture-${note.id}`, { type: 'note_added', data: { noteKind: note.note_kind, text: note.text } })}`);
  }
  return ids;
}
