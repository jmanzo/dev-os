import { describe, expect, test } from 'vitest';
import { calendarFor } from '../../../src/core/daily/calendar.ts';
import { dayList, followUpFrom, levelOf } from '../../../src/core/daily/day-list.ts';
import type { TaskState } from '../../../src/core/work/state.ts';

const zone = 'America/Bogota';
const at = (date: string, time = '14:00') => calendarFor(new Date(`${date}T${time}:00.000Z`), zone);
const client = { engagementId: 'eng_1', name: 'Cliente', version: 3, hasContract: true };

function waiting(overrides: Partial<TaskState>): TaskState {
  return {
    taskId: 'tsk_1',
    sequence: 1,
    title: 'Esperando respuesta',
    dueDate: null,
    deadline: false,
    waitingOn: 'con_2',
    waitingSince: '2026-11-20T14:00:00.000Z',
    estimate: null,
    lastLogEntryAt: null,
    closedAt: null,
    status: 'open',
    ...overrides,
  };
}

describe('the follow-up clock (US2)', () => {
  test('US2-1: waiting since Friday is not due on Tuesday and is due on Wednesday', () => {
    const task = waiting({});
    expect(levelOf(task, client, at('2026-11-24'))).toBeUndefined();
    expect(levelOf(task, client, at('2026-11-25'))).toBe(3);
  });

  test('a wait set at 23:30 Friday local counts as Friday, like 08:00 Friday', () => {
    const late = waiting({ waitingSince: '2026-11-21T04:30:00.000Z' });
    const early = waiting({ waitingSince: '2026-11-20T13:00:00.000Z' });
    for (const task of [late, early]) {
      expect(followUpFrom(task, zone)).toBe('2026-11-20');
      expect(levelOf(task, client, at('2026-11-24'))).toBeUndefined();
      expect(levelOf(task, client, at('2026-11-25'))).toBe(3);
    }
  });

  test('US2-2: a log entry naming the task on Wednesday moves the clock to Monday', () => {
    const task = waiting({ lastLogEntryAt: '2026-11-25T15:00:00.000Z' });
    expect(followUpFrom(task, zone)).toBe('2026-11-25');
    expect(levelOf(task, client, at('2026-11-27'))).toBeUndefined();
    expect(levelOf(task, client, at('2026-11-30'))).toBe(3);
  });

  test('a log entry before the wait does not move the clock back', () => {
    const task = waiting({ lastLogEntryAt: '2026-11-18T15:00:00.000Z' });
    expect(followUpFrom(task, zone)).toBe('2026-11-20');
    expect(dayList([{ task, engagement: client, waitingOnName: 'Ana Example' }], at('2026-11-25'), zone)[0]).toMatchObject({ level: 3, followUpFrom: '2026-11-20' });
  });
});
