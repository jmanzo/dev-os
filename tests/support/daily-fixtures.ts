import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Subject } from '../../src/core/events/index.ts';
import { bogota } from './clock.ts';
import { appendNow, versionNow } from './crm-store.ts';
import type { DailyStore } from './crm-store.ts';
import { addContact, addEngagement, addTask, call, link, makeWorld, nextKey } from './daily-setup.ts';
import type { World } from './daily-setup.ts';
import { acceptedAny, callIntent } from './intents.ts';
import type { WorkFolder } from './work-folder.ts';

const unit = 'ñandú-cotización-revisión-';

export function exactText(tag: string, length: number): string {
  let text = tag;
  while (Array.from(text).length < length) text += unit;
  const points = Array.from(text).slice(0, length);
  points[length - 1] = 'é';
  return points.join('');
}

export type StandupFixture = { store: DailyStore; world: World; engagements: Subject[]; contacts: string[]; todayTasks: string[] };

type StandupShape = {
  nameLength: number;
  tasks: { total: number; today: number; titleLength: number; estimate: number | null; alternateDeadline: boolean };
  contactChannels: number;
  hintLength: number;
  valueLength: number;
  logLength: number;
  recurring: { count: number; length: number };
  waitingTitleLength: number | null;
  done: { count: number; titleLength: number };
};

function buildStandup(store: DailyStore, shape: StandupShape, count = 12): StandupFixture {
  store.clock.set(bogota('2026-11-25'));
  const world = makeWorld(store);
  const engagements: Subject[] = [];
  const contacts: string[] = [];
  const todayTasks: string[] = [];
  for (let n = 1; n <= count; n += 1) {
    const tag = String(n).padStart(2, '0');
    const hint = exactText(`pista-${tag}-`, shape.hintLength);
    const engagement = addEngagement(world, exactText(`Cliente ${tag} `, shape.nameLength), {
      stage: 'active',
      channels: [{ name: 'slack', value: exactText(`#c${tag}`, shape.valueLength), accessHint: hint }],
    });
    const contactId = addContact(
      world,
      `Contacto ${tag}`,
      Array.from({ length: shape.contactChannels }, (_, index) => ({ name: index === 0 ? 'email' : 'whatsapp', value: exactText(`c${tag}-${String(index)}-`, shape.valueLength), accessHint: hint })),
    );
    link(world, engagement, contactId);
    const events = Array.from({ length: shape.tasks.total }, (_, index) => {
      const isToday = index < shape.tasks.today;
      const future = index - shape.tasks.today;
      return {
        type: 'task_added',
        data: {
          title: exactText(`T${tag}-${String(index + 1)} `, shape.tasks.titleLength),
          dueDate: isToday ? '2026-11-25' : '2026-12-05',
          ...(isToday ? {} : { deadline: shape.tasks.alternateDeadline ? future % 2 === 0 : false, ...(shape.tasks.estimate === null ? {} : { estimate: shape.tasks.estimate }) }),
        },
      };
    });
    const added = appendNow(store.store, engagement, nextKey('k-fx-tasks'), events);
    if (added.status !== 'accepted') throw new Error(JSON.stringify(added));
    if (shape.waitingTitleLength !== null) addTask(world, engagement, { title: exactText(`E${tag} `, shape.waitingTitleLength), waitingOn: contactId });
    for (const [index, event] of added.events.entries()) if (index < shape.tasks.today) todayTasks.push(`tsk_${String(event.sequence)}`);
    engagements.push(engagement);
    contacts.push(contactId);
  }
  store.clock.set(bogota('2026-11-24'));
  const checks = engagements.flatMap((engagement, index) => {
    const contact = { kind: 'contact' as const, id: contacts[index] ?? '' };
    const engagementChannels = store.store.read(engagement).events.filter((event) => event.type === 'channel_added').map((event) => `chn_${String(event.sequence)}`);
    const contactChannels = store.store.read(contact).events.filter((event) => event.type === 'channel_added').map((event) => `chn_${String(event.sequence)}`);
    return [
      { subject: engagement, version: versionNow(store.store, engagement), channelIds: engagementChannels },
      { subject: contact, version: versionNow(store.store, contact), channelIds: contactChannels },
    ];
  });
  acceptedAny(callIntent(store, 'mark_channel_checked', { idempotencyKey: nextKey('k-fx-check'), checks }));
  store.clock.set(bogota('2026-11-25'));
  for (const [index, engagement] of engagements.entries()) {
    const tag = String(index + 1).padStart(2, '0');
    acceptedAny(call(world, engagement, 'add_log_entry', { text: exactText(`log-${tag} `, shape.logLength) }));
    for (let note = 0; note < shape.recurring.count; note += 1) {
      acceptedAny(call(world, engagement, 'add_note', { noteKind: 'recurring', text: exactText(`rec-${tag}-${String(note)} `, shape.recurring.length) }));
    }
  }
  for (let n = 0; n < shape.done.count; n += 1) {
    const engagement = engagements[n % engagements.length];
    if (!engagement) break;
    const taskId = addTask(world, engagement, { title: exactText(`H${String(n)} `, shape.done.titleLength), estimate: 60 });
    acceptedAny(call(world, engagement, 'close_task', { taskId, summary: exactText(`hecho-${String(n)} `, shape.logLength) }));
  }
  return { store, world, engagements, contacts, todayTasks };
}

export function worstStandup(store: DailyStore): StandupFixture {
  return buildStandup(store, {
    nameLength: 40,
    tasks: { total: 8, today: 2, titleLength: 120, estimate: 60, alternateDeadline: true },
    contactChannels: 2,
    hintLength: 120,
    valueLength: 20,
    logLength: 600,
    recurring: { count: 2, length: 280 },
    waitingTitleLength: 120,
    done: { count: 10, titleLength: 120 },
  });
}

export function realisticStandup(store: DailyStore): StandupFixture {
  return buildStandup(store, {
    nameLength: 30,
    tasks: { total: 4, today: 2, titleLength: 80, estimate: null, alternateDeadline: false },
    contactChannels: 1,
    hintLength: 60,
    valueLength: 20,
    logLength: 400,
    recurring: { count: 1, length: 200 },
    waitingTitleLength: null,
    done: { count: 0, titleLength: 0 },
  });
}

export type BriefFixture = { store: DailyStore; world: World; engagement: Subject; contacts: string[] };

type BriefShape = {
  titleLength: number;
  contacts: number;
  channelsEach: number;
  hintLength: number;
  notes: { count: number; length: number };
  logs: { count: number; length: number };
  documents: { count: number; titleLength: number; pathLength: number };
};

function fileName(index: number, length: number): string {
  const head = `${String(index).padStart(2, '0')}-`;
  return `${head}${'p'.repeat(length - head.length - 3)}.md`;
}

function buildBrief(store: DailyStore, workFolder: WorkFolder, shape: BriefShape): BriefFixture {
  store.clock.set(bogota('2026-11-25'));
  const world = makeWorld(store);
  const engagement = addEngagement(world, exactText('Proyecto ', 40), { stage: 'active', folder: workFolder.folder });
  const contacts: string[] = [];
  for (let n = 1; n <= shape.contacts; n += 1) {
    const contactId = addContact(
      world,
      `Contacto ${String(n)}`,
      Array.from({ length: shape.channelsEach }, (_, index) => ({ name: index === 0 ? 'email' : 'whatsapp', value: exactText(`c${String(n)}-${String(index)}-`, 20), accessHint: exactText('pista ', shape.hintLength) })),
    );
    link(world, engagement, contactId);
    contacts.push(contactId);
  }
  const tasks = Array.from({ length: 8 }, (_, index) => ({
    type: 'task_added',
    data: { title: exactText(`T${String(index + 1)} `, shape.titleLength), dueDate: index < 2 ? '2026-11-25' : '2026-12-05', ...(index < 2 ? {} : { deadline: index % 2 === 0, estimate: 60 }) },
  }));
  const added = appendNow(store.store, engagement, nextKey('k-fb-tasks'), tasks);
  if (added.status !== 'accepted') throw new Error(JSON.stringify(added));
  for (let n = 0; n < shape.notes.count; n += 1) {
    acceptedAny(call(world, engagement, 'add_note', { noteKind: n % 3 === 0 ? 'recurring' : 'rule', text: exactText(`nota-${String(n)} `, shape.notes.length) }));
  }
  for (let n = 0; n < shape.logs.count; n += 1) {
    store.clock.advance(60_000);
    acceptedAny(call(world, engagement, 'add_log_entry', { text: exactText(`log-${String(n)} `, shape.logs.length) }));
  }
  for (let n = 0; n < shape.documents.count; n += 1) {
    const path = fileName(n, shape.documents.pathLength);
    writeFileSync(join(workFolder.folder, path), `# Documento ${String(n)}\n`);
    acceptedAny(call(world, engagement, 'add_document', { path, title: exactText(`doc-${String(n)} `, shape.documents.titleLength) }));
  }
  return { store, world, engagement, contacts };
}

export function worstBrief(store: DailyStore, workFolder: WorkFolder): BriefFixture {
  return buildBrief(store, workFolder, {
    titleLength: 120,
    contacts: 3,
    channelsEach: 2,
    hintLength: 120,
    notes: { count: 15, length: 280 },
    logs: { count: 10, length: 600 },
    documents: { count: 20, titleLength: 120, pathLength: 100 },
  });
}

export function realisticBrief(store: DailyStore, workFolder: WorkFolder): BriefFixture {
  return buildBrief(store, workFolder, {
    titleLength: 80,
    contacts: 2,
    channelsEach: 1,
    hintLength: 60,
    notes: { count: 10, length: 150 },
    logs: { count: 10, length: 400 },
    documents: { count: 20, titleLength: 60, pathLength: 60 },
  });
}
