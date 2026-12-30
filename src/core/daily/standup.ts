import type { NotPulledAlert } from './pulls.ts';
import type Database from 'better-sqlite3';
import { allEngagementIds, contactState, engagementState, versionOf } from '../crm/lookups.ts';
import type { ContactState, EngagementState } from '../crm/state.ts';
import { alertsFor } from './alerts.ts';
import type { AlertBlock } from './alerts.ts';
import { blockFor, channelGroups, isOneLine, orderBlocks } from './blocks.ts';
import type { Block, ChannelGroup, ChannelOwner } from './blocks.ts';
import { calendarFor, dateIn } from './calendar.ts';
import type { Calendar } from './calendar.ts';
import { compact, toSecond } from './compact.ts';
import { dayList, total } from './day-list.ts';
import type { DayEntry, Total } from './day-list.ts';
import { doneToday, nextDue, waitingTasks } from './day-parts.ts';
import type { DoneEntry, NextDueEntry, PartInput, WaitingTasks } from './day-parts.ts';
import { shortenStandup } from './shorten.ts';

export type LinkedContact = { state: ContactState; version: number };
export type OpenEngagement = { state: EngagementState; version: number; contacts: LinkedContact[] };
export type StandupResult = {
  status: 'ok';
  today: string;
  shortened?: true;
  dayList: DayEntry[];
  total?: Total;
  doneToday?: DoneEntry[];
  nextDue?: NextDueEntry[];
  waitingTasks?: WaitingTasks;
  engagements: unknown[];
  alerts?: { kind: string; id?: string; lastPulled?: string | null }[];
  procedure: string;
  workBlocks: string;
};
export type StandupContext = { now: () => Date; timeZone: string; procedure: string; workBlocks: string; backupFailed?: boolean; notPulled?: NotPulledAlert | null };

function liveEngagements(db: Database.Database): EngagementState[] {
  return allEngagementIds(db).flatMap((id) => {
    const state = engagementState(db, id);
    return state && !state.createdInError ? [state] : [];
  });
}

function openEngagements(db: Database.Database, live: readonly EngagementState[]): OpenEngagement[] {
  return live.flatMap((state) => {
    if (state.stage === 'closed') return [];
    const contacts = state.links.flatMap((link) => {
      const contact = contactState(db, link.contactId);
      return contact && !contact.createdInError ? [{ state: contact, version: versionOf(db, { kind: 'contact', id: link.contactId }) }] : [];
    });
    return [{ state, version: versionOf(db, { kind: 'engagement', id: state.id }), contacts }];
  });
}

function nameResolver(db: Database.Database): (contactId: string) => string {
  const names = new Map<string, string>();
  return (contactId) => {
    let name = names.get(contactId);
    if (name === undefined) {
      name = contactState(db, contactId)?.name ?? '';
      names.set(contactId, name);
    }
    return name;
  };
}

export function dayInputs(open: readonly OpenEngagement[], nameOf: (contactId: string) => string): PartInput[] {
  return open.flatMap((entry) =>
    entry.state.tasks
      .filter((task) => task.status === 'open')
      .map((task) => ({
        task,
        engagement: { engagementId: entry.state.id, name: entry.state.name, version: entry.version, hasContract: entry.state.hasContract },
        stage: entry.state.stage,
        waitingOnName: task.waitingOn === null ? null : nameOf(task.waitingOn),
      })),
  );
}

export type DayParts = {
  dayList: DayEntry[];
  total: Total | undefined;
  doneToday: DoneEntry[];
  nextDue: NextDueEntry[];
  waitingTasks: WaitingTasks | undefined;
};

export type Assembled = {
  calendar: Calendar;
  day: DayParts;
  blocks: Block[];
  open: OpenEngagement[];
};

export function assemble(db: Database.Database, now: Date, timeZone: string): Assembled {
  const calendar = calendarFor(now, timeZone);
  const live = liveEngagements(db);
  const open = openEngagements(db, live);
  const nameOf = nameResolver(db);
  const inputs = dayInputs(open, nameOf);
  const list = dayList(inputs, calendar, timeZone);
  const onList = new Set(list.map((entry) => entry.taskId));
  const built = open.map((entry) =>
    blockFor(
      {
        engagementId: entry.state.id,
        name: entry.state.name,
        stage: entry.state.stage,
        version: entry.version,
        tasks: entry.state.tasks,
        logEntries: entry.state.logEntries,
        notesInForce: entry.state.notesInForce,
      },
      onList,
      timeZone,
      nameOf,
      calendar.today,
    ),
  );
  const blocks = orderBlocks(built, list);
  const byId = new Map(open.map((entry) => [entry.state.id, entry]));
  const fullBlocks = blocks.filter((block) => !isOneLine(block.stage));
  const owners: ChannelOwner[][] = fullBlocks.map((block) => {
    const entry = byId.get(block.engagementId);
    if (!entry) return [];
    return [
      { kind: 'engagement', id: entry.state.id, version: entry.version, channels: entry.state.channels },
      ...entry.contacts.map((contact): ChannelOwner => ({ kind: 'contact', id: contact.state.id, version: contact.version, channels: contact.state.channels })),
    ];
  });
  for (const [index, groups] of channelGroups(owners, toSecond, (lastChecked) => dateIn(lastChecked, timeZone) === calendar.today).entries()) {
    const block = fullBlocks[index];
    if (block && groups.length > 0) (block as { channels?: ChannelGroup[] }).channels = groups;
  }
  const day = {
    dayList: list,
    total: total(list),
    doneToday: doneToday(live, calendar.today, timeZone),
    nextDue: nextDue(inputs, onList, calendar.today),
    waitingTasks: waitingTasks(inputs, onList),
  };
  return { calendar, day, blocks, open };
}

export function dayListNow(db: Database.Database, now: Date, timeZone: string): DayParts & { unchecked: ChannelGroup[] } {
  const assembled = assemble(db, now, timeZone);
  return { ...assembled.day, unchecked: uncheckedOf(assembled.blocks) };
}

export function uncheckedOf(blocks: readonly Block[]): ChannelGroup[] {
  return blocks.flatMap((block) =>
    ((block as { channels?: ChannelGroup[] }).channels ?? []).flatMap((group) => {
      const channels = group.channels.filter((channel) => channel.checkedToday !== true);
      return channels.length === 0 ? [] : [{ ...group, channels }];
    }),
  );
}

function alertBlocks(assembled: Assembled, timeZone: string): AlertBlock[] {
  const byId = new Map(assembled.open.map((entry) => [entry.state.id, entry]));
  return assembled.blocks.flatMap((block) => {
    const entry = byId.get(block.engagementId);
    if (!entry) return [];
    const latest = entry.state.logEntries.at(-1);
    const groups = (block as { channels?: ChannelGroup[] }).channels ?? [];
    return [
      {
        engagementId: block.engagementId,
        stage: block.stage,
        openTasks: entry.state.tasks.filter((task) => task.status === 'open').length,
        latestLogDate: latest === undefined ? null : dateIn(latest.storedAt, timeZone),
        channels: groups.flatMap((group) =>
          group.channels.map((channel) => ({ channelId: channel.channelId, lastCheckedDate: channel.lastChecked === undefined ? null : dateIn(channel.lastChecked, timeZone) })),
        ),
      },
    ];
  });
}

export function standup(db: Database.Database, context: StandupContext): StandupResult {
  const assembled = assemble(db, context.now(), context.timeZone);
  const result = {
    status: 'ok',
    today: assembled.calendar.today,
    ...assembled.day,
    engagements: assembled.blocks,
    alerts: [...alertsFor(alertBlocks(assembled, context.timeZone), assembled.calendar, false), ...(context.backupFailed === true ? [{ kind: 'backup_failed' as const }] : []), ...(context.notPulled ? [context.notPulled] : [])],
    procedure: context.procedure,
    workBlocks: context.workBlocks,
  };
  const compacted = compact(result, { keep: ['dayList', 'engagements'] }) as unknown as StandupResult;
  const shortened = shortenStandup<StandupResult>(compacted);
  if (shortened.overBudget !== true) return shortened;
  const rest: StandupResult & { overBudget?: true } = { ...shortened };
  delete rest.overBudget;
  return { ...rest, alerts: [...(rest.alerts ?? []), { kind: 'budget_exceeded' }] };
}
