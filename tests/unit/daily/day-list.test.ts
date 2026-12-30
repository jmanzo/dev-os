import { describe, expect, test } from 'vitest';
import { calendarFor } from '../../../src/core/daily/calendar.ts';
import { dayList, levelOf, total } from '../../../src/core/daily/day-list.ts';
import type { DayInput } from '../../../src/core/daily/day-list.ts';
import type { TaskState } from '../../../src/core/work/state.ts';

const wednesday = calendarFor(new Date('2026-11-25T14:00:00.000Z'), 'America/Bogota');
const friday = calendarFor(new Date('2026-11-20T14:00:00.000Z'), 'America/Bogota');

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

const prospect = { engagementId: 'eng_1', name: 'Prospecto Ejemplo', version: 10, hasContract: false };
const client = { engagementId: 'eng_2', name: 'Cliente Ejemplo', version: 20, hasContract: true };
const input = (t: TaskState, engagement = client): DayInput => ({ task: t, engagement, waitingOnName: t.waitingOn === null ? null : 'Ana Example' });

describe('levels (data-model §4)', () => {
  test('US1-1: a deadline due today, or overdue, is level 1', () => {
    expect(levelOf(task({ dueDate: '2026-11-25', deadline: true }), client, wednesday)).toBe(1);
    expect(levelOf(task({ dueDate: '2026-11-20', deadline: true }), client, wednesday)).toBe(1);
  });

  test('US1-2: no deadline, due today, is 2 with a contract and 5 without', () => {
    expect(levelOf(task({ dueDate: '2026-11-25' }), client, wednesday)).toBe(2);
    expect(levelOf(task({ dueDate: '2026-11-25' }), prospect, wednesday)).toBe(5);
  });

  test('US1-3: a follow-up due is level 3, on any stage', () => {
    const waiting = task({ waitingOn: 'con_5', waitingSince: '2026-11-20T14:00:00.000Z' });
    expect(levelOf(waiting, client, wednesday)).toBe(3);
    expect(levelOf(waiting, prospect, wednesday)).toBe(3);
  });

  test('US1-4: a deadline due on the next business day is level 4', () => {
    expect(levelOf(task({ dueDate: '2026-11-26', deadline: true }), client, wednesday)).toBe(4);
  });

  test('Friday: deadlines due Saturday, Sunday and Monday are level 4, and Tuesday is not listed', () => {
    for (const dueDate of ['2026-11-21', '2026-11-22', '2026-11-23']) expect(levelOf(task({ dueDate, deadline: true }), client, friday)).toBe(4);
    expect(levelOf(task({ dueDate: '2026-11-24', deadline: true }), client, friday)).toBeUndefined();
  });

  test('US1-8: a deadline waiting on a contact is listed by date: 1 when due, 4 when soon', () => {
    const waitingSince = '2026-11-25T08:00:00.000Z';
    expect(levelOf(task({ dueDate: '2026-11-25', deadline: true, waitingOn: 'con_5', waitingSince }), client, wednesday)).toBe(1);
    expect(levelOf(task({ dueDate: '2026-11-26', deadline: true, waitingOn: 'con_5', waitingSince }), client, wednesday)).toBe(4);
  });

  test('US1-7: exclusions', () => {
    expect(levelOf(task(), client, wednesday)).toBeUndefined();
    expect(levelOf(task({ dueDate: '2026-11-25', waitingOn: 'con_5', waitingSince: '2026-11-25T08:00:00.000Z' }), client, wednesday)).toBeUndefined();
    expect(levelOf(task({ dueDate: '2026-11-25', status: 'closed' }), client, wednesday)).toBeUndefined();
    expect(levelOf(task({ dueDate: '2026-11-25', status: 'dropped' }), client, wednesday)).toBeUndefined();
  });

  test('a task that is due and also a follow-up appears once, at its lowest level (US1-5)', () => {
    const both = task({ dueDate: '2026-11-25', deadline: true, waitingOn: 'con_5', waitingSince: '2026-11-18T14:00:00.000Z' });
    expect(dayList([input(both)], wednesday)).toHaveLength(1);
    expect(dayList([input(both)], wednesday)[0]?.level).toBe(1);
  });
});

describe('order (US1-6)', () => {
  test('level, then estimate with none last, then overdue first, then due date, then sequence', () => {
    const level1Long = task({ dueDate: '2026-11-25', deadline: true, estimate: 90 });
    const level1Short = task({ dueDate: '2026-11-25', deadline: true, estimate: 15 });
    const level1None = task({ dueDate: '2026-11-25', deadline: true });
    const level2Overdue = task({ dueDate: '2026-11-20', estimate: 30 });
    const level2Today = task({ dueDate: '2026-11-25', estimate: 30 });
    const level2Older = task({ dueDate: '2026-11-23', estimate: 30 });
    const level4 = task({ dueDate: '2026-11-26', deadline: true, estimate: 5 });
    const ordered = dayList([level4, level2Today, level1None, level2Older, level1Long, level2Overdue, level1Short].map((t) => input(t)), wednesday);
    expect(ordered.map((entry) => entry.taskId)).toEqual([
      level1Short.taskId,
      level1Long.taskId,
      level1None.taskId,
      level2Overdue.taskId,
      level2Older.taskId,
      level2Today.taskId,
      level4.taskId,
    ]);
  });

  test('equal in every other respect, the task added first comes first', () => {
    const first = task({ dueDate: '2026-11-25', estimate: 30 });
    const second = task({ dueDate: '2026-11-25', estimate: 30 });
    expect(dayList([input(second), input(first)], wednesday).map((entry) => entry.taskId)).toEqual([first.taskId, second.taskId]);
  });
});

describe('total (FR-007)', () => {
  test('sums the estimates and counts the tasks without one, leaving out a zero field', () => {
    const entries = dayList(
      [task({ dueDate: '2026-11-25', estimate: 30 }), task({ dueDate: '2026-11-25', estimate: 15 }), task({ dueDate: '2026-11-25' })].map((t) => input(t)),
      wednesday,
    );
    expect(total(entries)).toEqual({ estimate: 45, withoutEstimate: 1 });
    expect(total(dayList([input(task({ dueDate: '2026-11-25', estimate: 30 }))], wednesday))).toEqual({ estimate: 30 });
    expect(total(dayList([input(task({ dueDate: '2026-11-25' }))], wednesday))).toEqual({ withoutEstimate: 1 });
    expect(total([])).toBeUndefined();
  });
});

describe('the entry shape (FR-006)', () => {
  test('carries the engagement, version and, when waiting, the contact and followUpFrom', () => {
    const waiting = task({ title: 'Enviar cotización revisada', dueDate: '2026-11-25', deadline: true, estimate: 30, waitingOn: 'con_5', waitingSince: '2026-11-20T14:00:00.000Z' });
    expect(dayList([input(waiting)], wednesday)).toEqual([
      {
        taskId: waiting.taskId,
        engagementId: 'eng_2',
        engagement: 'Cliente Ejemplo',
        version: 20,
        title: 'Enviar cotización revisada',
        level: 1,
        dueDate: '2026-11-25',
        deadline: true,
        estimate: 30,
        waitingOn: { contactId: 'con_5', name: 'Ana Example' },
        followUpFrom: '2026-11-20',
      },
    ]);
    const plain = dayList([input(task({ dueDate: '2026-11-25' }))], wednesday)[0];
    expect(plain).not.toHaveProperty('followUpFrom');
    expect(plain?.waitingOn).toBeNull();
  });
});
