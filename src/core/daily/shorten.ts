export const standupLimit = 30_000;

export function measure(value: unknown): number {
  return Array.from(JSON.stringify(value)).length;
}

type Json = Record<string, unknown>;
type Line = { taskId: string; dueDate?: string | null };

const oneLineStages: readonly string[] = ['identified', 'paused'];
const textCut = 280;
const recurringCut = 140;

function sequenceOf(taskId: string): number {
  return Number(taskId.slice(taskId.indexOf('_') + 1));
}

function otherTasksOf(tasks: readonly Line[]): Json {
  const dated = tasks.filter((task) => typeof task.dueDate === 'string');
  const pool = dated.length > 0 ? dated : tasks;
  const first = pool.reduce((best, task) => {
    const left = best.dueDate;
    const right = task.dueDate;
    if (typeof left === 'string' && typeof right === 'string' && left !== right) return right < left ? task : best;
    return sequenceOf(task.taskId) < sequenceOf(best.taskId) ? task : best;
  });
  return { count: tasks.length, nextAction: { taskId: first.taskId, ...(typeof first.dueDate === 'string' ? { dueDate: first.dueDate } : {}) } };
}

function fullBlocksFromLast(engagements: Json[]): Json[] {
  return engagements.filter((block) => !oneLineStages.includes(String(block.stage))).reverse();
}

export function shortenStandup<T extends { engagements: unknown[] }>(result: T, limit = standupLimit): T & { shortened?: true; overBudget?: true } {
  if (measure(result) <= limit) return result;
  const shortened = structuredClone(result) as T & { shortened?: true; overBudget?: true };
  shortened.shortened = true;
  const blocks = fullBlocksFromLast(shortened.engagements as Json[]);
  const fits = (): boolean => measure(shortened) <= limit;

  for (const block of blocks) {
    const tasks = block.tasks as Line[] | undefined;
    if (tasks === undefined || tasks.length === 0) continue;
    block.otherTasks = otherTasksOf(tasks);
    delete block.tasks;
    if (fits()) return shortened;
  }
  for (const block of blocks) {
    const entry = block.latestLogEntry as { text?: string } | undefined;
    if (entry?.text === undefined) continue;
    const points = Array.from(entry.text);
    if (points.length <= textCut) continue;
    entry.text = points.slice(0, textCut).join('');
    (entry as Json).cut = true;
    if (fits()) return shortened;
  }
  for (const block of blocks) {
    if (block.latestLogEntry === undefined) continue;
    block.latestLogEntry = { leftOut: true };
    if (fits()) return shortened;
  }
  for (const block of blocks) {
    const notes = (block.recurring ?? []) as { text: string; cut?: true }[];
    const long = notes.filter((note) => Array.from(note.text).length > recurringCut);
    if (long.length === 0) continue;
    for (const note of long) {
      note.text = Array.from(note.text).slice(0, recurringCut).join('');
      note.cut = true;
    }
    if (fits()) return shortened;
  }
  for (const block of blocks) {
    const notes = (block.recurring ?? []) as unknown[];
    if (notes.length === 0) continue;
    block.recurringLeftOut = notes.length;
    delete block.recurring;
    if (fits()) return shortened;
  }
  shortened.overBudget = true;
  return shortened;
}

export const briefLimit = 15_000;
const briefKeep = 5;

type BriefLike = { documents?: unknown[]; logEntries?: unknown[]; documentsLeftOut?: number; logEntriesLeftOut?: number };

export function shortenBrief<T extends BriefLike>(result: T, limit = briefLimit): T & { shortened?: true } {
  if (measure(result) <= limit) return result;
  const shortened = structuredClone(result) as T & { shortened?: true };
  shortened.shortened = true;
  const fits = (): boolean => measure(shortened) <= limit;
  const documents = shortened.documents;
  if (documents !== undefined) {
    while (documents.length > briefKeep) {
      documents.pop();
      shortened.documentsLeftOut = (shortened.documentsLeftOut ?? 0) + 1;
      if (fits()) return shortened;
    }
  }
  const entries = shortened.logEntries;
  if (entries !== undefined) {
    while (entries.length > briefKeep) {
      entries.pop();
      shortened.logEntriesLeftOut = (shortened.logEntriesLeftOut ?? 0) + 1;
      if (fits()) return shortened;
    }
  }
  return shortened;
}
