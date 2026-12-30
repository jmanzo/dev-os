import type { TaskState } from '../work/state.ts';
import { businessDaysAfter, dateIn } from './calendar.ts';
import type { Calendar } from './calendar.ts';

export type EngagementInfo = { engagementId: string; name: string; version: number; hasContract: boolean };
export type DayInput = { task: TaskState; engagement: EngagementInfo; waitingOnName: string | null };

export type DayEntry = {
  taskId: string;
  engagementId: string;
  engagement: string;
  version: number;
  title: string;
  level: number;
  dueDate: string | null;
  deadline: boolean;
  estimate: number | null;
  waitingOn: { contactId: string; name: string } | null;
  followUpFrom?: string;
};

export type Total = { estimate?: number; withoutEstimate?: number };

const followUpDays = 3;

export function followUpFrom(task: TaskState, timeZone: string): string | undefined {
  if (task.waitingOn === null || task.waitingSince === null) return undefined;
  const dates = [dateIn(task.waitingSince, timeZone)];
  if (task.lastLogEntryAt !== null) dates.push(dateIn(task.lastLogEntryAt, timeZone));
  return dates.reduce((latest, date) => (date > latest ? date : latest));
}

export function levelOf(task: TaskState, engagement: { hasContract: boolean }, calendar: Calendar, timeZone = 'America/Bogota'): number | undefined {
  if (task.status !== 'open') return undefined;
  const { today } = calendar;
  const due = task.dueDate !== null && task.dueDate <= today;
  const soon = task.deadline && task.dueDate !== null && today < task.dueDate && task.dueDate <= calendar.nextBusinessDay;
  const from = followUpFrom(task, timeZone);
  const followUpDue = from !== undefined && businessDaysAfter(from, today) >= followUpDays;
  const byDate = task.waitingOn === null || task.deadline;
  if (byDate && task.deadline && due) return 1;
  if (byDate && !task.deadline && due && engagement.hasContract) return 2;
  if (followUpDue) return 3;
  if (byDate && soon) return 4;
  if (byDate && !task.deadline && due && !engagement.hasContract) return 5;
  return undefined;
}

function compareNullable(a: number | string | null, b: number | string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : 1;
}

export function entryKey(entry: Pick<DayEntry, 'dueDate' | 'estimate'> & { sequence: number }, today: string): (number | string | null)[] {
  return [entry.estimate, entry.dueDate !== null && entry.dueDate < today ? 0 : 1, entry.dueDate, entry.sequence];
}

export function compareByKey(
  a: { level?: number; estimate: number | null; dueDate: string | null; sequence: number },
  b: { level?: number; estimate: number | null; dueDate: string | null; sequence: number },
  today: string,
): number {
  const level = (a.level ?? 99) - (b.level ?? 99);
  if (level !== 0) return level;
  const left = entryKey(a, today);
  const right = entryKey(b, today);
  for (let index = 0; index < left.length; index += 1) {
    const difference = compareNullable(left[index] ?? null, right[index] ?? null);
    if (difference !== 0) return difference;
  }
  return 0;
}

export function dayList(inputs: readonly DayInput[], calendar: Calendar, timeZone = 'America/Bogota'): DayEntry[] {
  const listed = inputs.flatMap((input) => {
    const level = levelOf(input.task, input.engagement, calendar, timeZone);
    return level === undefined ? [] : [{ input, level }];
  });
  listed.sort((a, b) => compareByKey({ level: a.level, ...a.input.task }, { level: b.level, ...b.input.task }, calendar.today));
  return listed.map(({ input, level }) => {
    const { task, engagement } = input;
    const from = followUpFrom(task, timeZone);
    return {
      taskId: task.taskId,
      engagementId: engagement.engagementId,
      engagement: engagement.name,
      version: engagement.version,
      title: task.title,
      level,
      dueDate: task.dueDate,
      deadline: task.deadline,
      estimate: task.estimate,
      waitingOn: task.waitingOn === null ? null : { contactId: task.waitingOn, name: input.waitingOnName ?? '' },
      ...(from === undefined ? {} : { followUpFrom: from }),
    };
  });
}

export function total(entries: readonly DayEntry[]): Total | undefined {
  if (entries.length === 0) return undefined;
  const estimate = entries.reduce((sum, entry) => sum + (entry.estimate ?? 0), 0);
  const withoutEstimate = entries.filter((entry) => entry.estimate === null).length;
  return { ...(estimate > 0 ? { estimate } : {}), ...(withoutEstimate > 0 ? { withoutEstimate } : {}) };
}
