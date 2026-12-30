import type { TaskState } from '../work/state.ts';
import { isOneLine } from './blocks.ts';
import { dateIn } from './calendar.ts';
import type { DayInput } from './day-list.ts';

export type PartInput = DayInput & { stage: string };

export type DoneEntry = { taskId: string; engagement: string; title: string; estimate: number | null };

export type NextDueEntry = {
  taskId: string;
  engagementId: string;
  engagement: string;
  title: string;
  dueDate: string;
  deadline: boolean;
  estimate: number | null;
  waitingOn: { contactId: string; name: string } | null;
};

export type WaitingTasks = { count: number; engagements: string[] };

const nextDueLimit = 5;

export function doneToday(engagements: readonly { name: string; tasks: readonly TaskState[] }[], today: string, timeZone: string): DoneEntry[] {
  return engagements
    .flatMap(({ name, tasks }) => tasks.flatMap((task) => (task.closedAt !== null && dateIn(task.closedAt, timeZone) === today ? [{ task, name, closedAt: task.closedAt }] : [])))
    .sort((a, b) => (a.closedAt === b.closedAt ? 0 : a.closedAt < b.closedAt ? -1 : 1))
    .map(({ task, name }) => ({ taskId: task.taskId, engagement: name, title: task.title, estimate: task.estimate }));
}

function offTheDayList(inputs: readonly PartInput[], onDayList: ReadonlySet<string>): PartInput[] {
  return inputs.filter(({ task, stage }) => task.status === 'open' && !isOneLine(stage) && !onDayList.has(task.taskId));
}

type Dated = TaskState & { dueDate: string };

function compareDue(a: Dated, b: Dated): number {
  if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
  if (a.deadline !== b.deadline) return a.deadline ? -1 : 1;
  return a.sequence - b.sequence;
}

export function nextDue(inputs: readonly PartInput[], onDayList: ReadonlySet<string>, today: string): NextDueEntry[] {
  return offTheDayList(inputs, onDayList)
    .flatMap((input) => {
      const { dueDate } = input.task;
      return dueDate !== null && dueDate > today ? [{ ...input, task: { ...input.task, dueDate } }] : [];
    })
    .sort((a, b) => compareDue(a.task, b.task))
    .slice(0, nextDueLimit)
    .map(({ task, engagement, waitingOnName }) => ({
      taskId: task.taskId,
      engagementId: engagement.engagementId,
      engagement: engagement.name,
      title: task.title,
      dueDate: task.dueDate,
      deadline: task.deadline,
      estimate: task.estimate,
      waitingOn: task.waitingOn === null ? null : { contactId: task.waitingOn, name: waitingOnName ?? '' },
    }));
}

export function waitingTasks(inputs: readonly PartInput[], onDayList: ReadonlySet<string>): WaitingTasks | undefined {
  const waiting = offTheDayList(inputs, onDayList).filter(({ task }) => task.waitingOn !== null);
  if (waiting.length === 0) return undefined;
  const names = new Set(waiting.map(({ engagement }) => engagement.name));
  return { count: waiting.length, engagements: [...names].sort((a, b) => a.localeCompare(b, 'es')) };
}
