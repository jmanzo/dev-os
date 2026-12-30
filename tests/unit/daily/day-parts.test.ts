import { describe, expect, test } from 'vitest';
import { doneToday, nextDue, waitingTasks } from '../../../src/core/daily/day-parts.ts';
import type { PartInput } from '../../../src/core/daily/day-parts.ts';
import type { TaskState } from '../../../src/core/work/state.ts';

const today = '2026-11-25';
const none = new Set<string>();

let sequence = 0;
function task(overrides: Partial<TaskState> = {}): TaskState {
  sequence += 1;
  return {
    taskId: `tsk_${String(sequence)}`,
    sequence,
    title: `Tarea ${String(sequence)}`,
    dueDate: null,
    deadline: false,
    waitingOn: null,
    waitingSince: null,
    estimate: null,
    lastLogEntryAt: null,
    closedAt: null,
    status: 'open',
    ...overrides,
  };
}

function input(value: TaskState, name = 'Tienda Ejemplo', stage = 'active'): PartInput {
  return { task: value, engagement: { engagementId: `eng_${name}`, name, version: 1, hasContract: true }, stage, waitingOnName: value.waitingOn === null ? null : 'Ana Example' };
}

const ids = (inputs: PartInput[], onDayList: ReadonlySet<string> = none): string[] => nextDue(inputs, onDayList, today).map((entry) => entry.taskId);
const shownStages = ['contacted', 'conversation', 'proposal', 'active', 'waiting'];
const hiddenStages = ['identified', 'paused'];

describe('nextDue (FR-005, FR-006)', () => {
  test('holds only the open tasks due after today', () => {
    const later = task({ dueDate: '2026-11-26' });
    const others = [task({ dueDate: today }), task({ dueDate: '2026-11-20' }), task(), task({ dueDate: '2026-11-27', status: 'closed' }), task({ dueDate: '2026-11-27', status: 'dropped' })];
    expect(ids([...others, later].map((entry) => input(entry)))).toEqual([later.taskId]);
  });

  test('leaves out a task that is on the day list, such as a deadline due the next business day', () => {
    const soon = task({ dueDate: '2026-11-26', deadline: true });
    const later = task({ dueDate: '2026-11-27' });
    expect(ids([input(soon), input(later)], new Set([soon.taskId]))).toEqual([later.taskId]);
  });

  test('orders by due date, then deadlines first, then the order added, whatever the estimate', () => {
    const last = task({ dueDate: '2026-12-02', estimate: 5 });
    const second = task({ dueDate: '2026-12-01', estimate: 240 });
    const third = task({ dueDate: '2026-12-01', estimate: 5 });
    const first = task({ dueDate: '2026-12-01', deadline: true });
    expect(ids([last, third, second, first].map((entry) => input(entry)))).toEqual([first.taskId, second.taskId, third.taskId, last.taskId]);
  });

  test('holds at most 5', () => {
    const tasks = Array.from({ length: 7 }, (_, index) => task({ dueDate: `2026-12-0${String(index + 1)}` }));
    expect(ids(tasks.map((entry) => input(entry)))).toEqual(tasks.slice(0, 5).map((entry) => entry.taskId));
  });

  test('includes a waiting task with its contact, in the shape of the contract', () => {
    const waiting = task({ dueDate: '2026-12-05', deadline: true, estimate: 60, waitingOn: 'con_3', waitingSince: '2026-11-25T14:00:00.000Z' });
    expect(nextDue([input(waiting)], none, today)).toEqual([
      {
        taskId: waiting.taskId,
        engagementId: 'eng_Tienda Ejemplo',
        engagement: 'Tienda Ejemplo',
        title: waiting.title,
        dueDate: '2026-12-05',
        deadline: true,
        estimate: 60,
        waitingOn: { contactId: 'con_3', name: 'Ana Example' },
      },
    ]);
  });

  test.each(shownStages)('covers an engagement in %s', (stage) => {
    expect(ids([input(task({ dueDate: '2026-12-01' }), 'X', stage)])).toHaveLength(1);
  });

  test.each(hiddenStages)('leaves out an engagement in %s', (stage) => {
    expect(ids([input(task({ dueDate: '2026-12-01' }), 'X', stage)])).toEqual([]);
  });
});

describe('waitingTasks (FR-004, FR-006)', () => {
  const waiting = (overrides: Partial<TaskState> = {}): TaskState => task({ waitingOn: 'con_3', waitingSince: '2026-11-25T14:00:00.000Z', ...overrides });

  test('counts the open tasks that wait, with or without a due date, and names each engagement once in alphabetical order', () => {
    const inputs = [input(waiting(), 'Tienda'), input(waiting({ dueDate: '2026-12-05' }), 'Tienda'), input(waiting(), 'Ébano'), input(waiting(), 'Faro'), input(task(), 'Otra'), input(waiting({ status: 'closed' }), 'Cerrada')];
    expect(waitingTasks(inputs, none)).toEqual({ count: 4, engagements: ['Ébano', 'Faro', 'Tienda'] });
  });

  test('leaves out a task that is on the day list, and is undefined with none left', () => {
    const due = waiting();
    expect(waitingTasks([input(due)], new Set([due.taskId]))).toBeUndefined();
    expect(waitingTasks([], none)).toBeUndefined();
  });

  test.each(shownStages)('covers an engagement in %s', (stage) => {
    expect(waitingTasks([input(waiting(), 'X', stage)], none)).toEqual({ count: 1, engagements: ['X'] });
  });

  test.each(hiddenStages)('leaves out an engagement in %s', (stage) => {
    expect(waitingTasks([input(waiting(), 'X', stage)], none)).toBeUndefined();
  });
});

describe('doneToday (FR-003, FR-008)', () => {
  const zone = 'America/Bogota';
  const closed = (closedAt: string, overrides: Partial<TaskState> = {}): TaskState => task({ status: 'closed', closedAt, ...overrides });

  test('holds the tasks closed today in the order they were closed, across engagements, in the shape of the contract', () => {
    const second = closed('2026-11-25T16:00:00.000Z', { estimate: 30 });
    const first = closed('2026-11-25T14:00:00.000Z');
    const third = closed('2026-11-26T04:59:59.000Z');
    const done = doneToday([{ name: 'Tienda', tasks: [third, second] }, { name: 'Faro', tasks: [first] }], today, zone);
    expect(done).toEqual([
      { taskId: first.taskId, engagement: 'Faro', title: first.title, estimate: null },
      { taskId: second.taskId, engagement: 'Tienda', title: second.title, estimate: 30 },
      { taskId: third.taskId, engagement: 'Tienda', title: third.title, estimate: null },
    ]);
  });

  test('leaves out a task closed yesterday at 20:00 in Bogotá, an open one and a dropped one', () => {
    const tasks = [closed('2026-11-25T01:00:00.000Z'), task(), task({ status: 'dropped' })];
    expect(doneToday([{ name: 'Tienda', tasks }], today, zone)).toEqual([]);
  });
});
