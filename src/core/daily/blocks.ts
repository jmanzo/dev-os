import type { Channel } from '../crm/state.ts';
import type { LogEntryState, NoteState, TaskState } from '../work/state.ts';
import { dateIn } from './calendar.ts';
import { compareByKey } from './day-list.ts';
import type { DayEntry } from './day-list.ts';

export type BlockInput = {
  engagementId: string;
  name: string;
  stage: string;
  version: number;
  tasks: readonly TaskState[];
  logEntries: readonly LogEntryState[];
  notesInForce: readonly NoteState[];
};

export type TaskLine = {
  taskId: string;
  title: string;
  dueDate: string | null;
  deadline: boolean;
  estimate: number | null;
  waitingOn: { contactId: string; name: string } | null;
};

export type NextAction = { taskId: string; title: string; dueDate?: string };

export type ChannelLine = { channelId: string; name: string; value: string; lastChecked?: string; checkedToday?: true; accessHint?: string };
export type ChannelGroup = { kind: 'engagement' | 'contact'; id: string; version: number; channels: ChannelLine[] };

export type FullBlock = {
  engagementId: string;
  name: string;
  stage: string;
  version: number;
  tasks: TaskLine[];
  latestLogEntry?: { text: string; date: string };
  channels?: ChannelGroup[];
  recurring: { noteId: string; text: string }[];
};

export type OneLineBlock = { engagementId: string; name: string; stage: string; version: number; nextAction?: NextAction };
export type Block = FullBlock | OneLineBlock;
export type BuiltBlock = { block: Block; nextAction?: NextAction };

const oneLineStages: readonly string[] = ['identified', 'paused'];

export function isOneLine(stage: string): boolean {
  return oneLineStages.includes(stage);
}

export function nextAction(tasks: readonly TaskState[]): NextAction | undefined {
  const open = tasks.filter((task) => task.status === 'open');
  const dated = open.filter((task) => task.dueDate !== null);
  const pool = dated.length > 0 ? dated : open;
  const first = pool.reduce<TaskState | undefined>((best, task) => {
    if (best === undefined) return task;
    if (task.dueDate !== null && best.dueDate !== null && task.dueDate !== best.dueDate) return task.dueDate < best.dueDate ? task : best;
    return task.sequence < best.sequence ? task : best;
  }, undefined);
  if (first === undefined) return undefined;
  return { taskId: first.taskId, title: first.title, ...(first.dueDate === null ? {} : { dueDate: first.dueDate }) };
}

export function blockFor(input: BlockInput, onDayList: ReadonlySet<string>, timeZone: string, nameOf: (contactId: string) => string, today: string): BuiltBlock {
  const open = input.tasks.filter((task) => task.status === 'open');
  const next = nextAction(open);
  const nextPart = next === undefined ? {} : { nextAction: next };
  const head = { engagementId: input.engagementId, name: input.name, stage: input.stage, version: input.version };
  if (isOneLine(input.stage)) return { block: { ...head, ...nextPart }, ...nextPart };
  const others = open
    .filter((task) => !onDayList.has(task.taskId))
    .sort((a, b) => compareByKey(a, b, today))
    .map(
      (task): TaskLine => ({
        taskId: task.taskId,
        title: task.title,
        dueDate: task.dueDate,
        deadline: task.deadline,
        estimate: task.estimate,
        waitingOn: task.waitingOn === null ? null : { contactId: task.waitingOn, name: nameOf(task.waitingOn) },
      }),
    );
  const latest = input.logEntries.at(-1);
  const block: FullBlock = {
    ...head,
    tasks: others,
    ...(latest === undefined ? {} : { latestLogEntry: { text: latest.text, date: dateIn(latest.storedAt, timeZone) } }),
    recurring: input.notesInForce.filter((note) => note.noteKind === 'recurring').map((note) => ({ noteId: note.noteId, text: note.text })),
  };
  return { block, ...nextPart };
}

function compareNullableDate(a: string | undefined, b: string | undefined): number {
  if (a === b) return 0;
  if (a === undefined) return 1;
  if (b === undefined) return -1;
  return a < b ? -1 : 1;
}

export function orderBlocks(built: readonly BuiltBlock[], dayList: readonly DayEntry[]): Block[] {
  const position = new Map<string, number>();
  for (const [index, entry] of dayList.entries()) if (!position.has(entry.engagementId)) position.set(entry.engagementId, index);
  const rank = (entry: BuiltBlock): number => {
    if (isOneLine(entry.block.stage)) return 2;
    return position.has(entry.block.engagementId) ? 0 : 1;
  };
  return [...built]
    .sort((a, b) => {
      const byRank = rank(a) - rank(b);
      if (byRank !== 0) return byRank;
      if (rank(a) === 0) return (position.get(a.block.engagementId) ?? 0) - (position.get(b.block.engagementId) ?? 0);
      if (rank(a) === 1) {
        const byDue = compareNullableDate(a.nextAction?.dueDate, b.nextAction?.dueDate);
        if (byDue !== 0) return byDue;
      }
      return a.block.name < b.block.name ? -1 : a.block.name > b.block.name ? 1 : 0;
    })
    .map((entry) => entry.block);
}

export function channelLine(channel: Channel, toSecond: (instant: string) => string): ChannelLine {
  return {
    channelId: channel.channelId,
    name: channel.name,
    value: channel.value,
    ...(channel.lastChecked === null ? {} : { lastChecked: toSecond(channel.lastChecked) }),
    ...(channel.accessHint === null ? {} : { accessHint: channel.accessHint }),
  };
}

export type ChannelOwner = { kind: 'engagement' | 'contact'; id: string; version: number; channels: readonly Channel[] };

export function channelGroups(
  blocks: readonly (readonly ChannelOwner[])[],
  toSecond: (instant: string) => string,
  isToday: (instant: string) => boolean,
): ChannelGroup[][] {
  const line = (channel: Channel): ChannelLine => ({
    ...channelLine(channel, toSecond),
    ...(channel.lastChecked !== null && isToday(channel.lastChecked) ? { checkedToday: true } : {}),
  });
  const seen = new Set<string>();
  return blocks.map((owners) =>
    owners.flatMap((owner) => {
      const channels = owner.channels.filter((channel) => !seen.has(channel.channelId));
      for (const channel of channels) seen.add(channel.channelId);
      if (channels.length === 0) return [];
      return [{ kind: owner.kind, id: owner.id, version: owner.version, channels: channels.map(line) }];
    }),
  );
}
