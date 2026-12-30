import { describe, expect, test } from 'vitest';
import { alertsFor } from '../../../src/core/daily/alerts.ts';
import type { AlertBlock } from '../../../src/core/daily/alerts.ts';
import { calendarFor } from '../../../src/core/daily/calendar.ts';

const calendar = calendarFor(new Date('2026-11-25T14:00:00.000Z'), 'America/Bogota');

function block(overrides: Partial<AlertBlock> = {}): AlertBlock {
  return { engagementId: 'eng_1', stage: 'active', openTasks: 1, latestLogDate: '2026-11-25', channels: [], ...overrides };
}

describe('alerts on fixed dates (data-model §5)', () => {
  test('no_log_entry: active, 5 business days old (US6-1), none at all, but not 4 days (US6-2) and not another stage', () => {
    expect(alertsFor([block({ latestLogDate: '2026-11-18' })], calendar, false)).toEqual([{ kind: 'no_log_entry', id: 'eng_1' }]);
    expect(alertsFor([block({ latestLogDate: '2026-11-19' })], calendar, false)).toEqual([]);
    expect(alertsFor([block({ latestLogDate: null })], calendar, false)).toEqual([{ kind: 'no_log_entry', id: 'eng_1' }]);
    expect(alertsFor([block({ stage: 'proposal', latestLogDate: null })], calendar, false)).toEqual([]);
  });

  test('no_open_task: an open engagement with none, but not at paused (US6-3)', () => {
    expect(alertsFor([block({ openTasks: 0 })], calendar, false)).toEqual([{ kind: 'no_open_task', id: 'eng_1' }]);
    expect(alertsFor([block({ stage: 'paused', openTasks: 0, latestLogDate: null })], calendar, false)).toEqual([]);
    expect(alertsFor([block({ stage: 'identified', openTasks: 0 })], calendar, false)).toEqual([{ kind: 'no_open_task', id: 'eng_1' }]);
  });

  test('channel_not_checked: last checked Monday or never raises, Tuesday does not (US6-4)', () => {
    const channels = [
      { channelId: 'chn_1', lastCheckedDate: '2026-11-23' },
      { channelId: 'chn_2', lastCheckedDate: null },
      { channelId: 'chn_3', lastCheckedDate: '2026-11-24' },
      { channelId: 'chn_4', lastCheckedDate: '2026-11-25' },
    ];
    expect(alertsFor([block({ channels })], calendar, false)).toEqual([
      { kind: 'channel_not_checked', id: 'chn_1' },
      { kind: 'channel_not_checked', id: 'chn_2' },
    ]);
  });

  test('budget_exceeded has no id and appears only when over budget', () => {
    expect(alertsFor([block()], calendar, true)).toEqual([{ kind: 'budget_exceeded' }]);
    expect(alertsFor([block()], calendar, false)).toEqual([]);
  });

  test('the order is by kind, then by block order', () => {
    const first = block({ engagementId: 'eng_1', latestLogDate: null, openTasks: 0, channels: [{ channelId: 'chn_1', lastCheckedDate: null }] });
    const second = block({ engagementId: 'eng_2', latestLogDate: null, openTasks: 0, channels: [{ channelId: 'chn_2', lastCheckedDate: null }] });
    expect(alertsFor([first, second], calendar, true)).toEqual([
      { kind: 'no_log_entry', id: 'eng_1' },
      { kind: 'no_log_entry', id: 'eng_2' },
      { kind: 'no_open_task', id: 'eng_1' },
      { kind: 'no_open_task', id: 'eng_2' },
      { kind: 'channel_not_checked', id: 'chn_1' },
      { kind: 'channel_not_checked', id: 'chn_2' },
      { kind: 'budget_exceeded' },
    ]);
  });

  test('an engagement that triggers no rule is named by no alert (US6-5)', () => {
    expect(alertsFor([block({ channels: [{ channelId: 'chn_1', lastCheckedDate: '2026-11-25' }] })], calendar, false)).toEqual([]);
  });
});
