import { businessDaysAfter } from './calendar.ts';
import type { Calendar } from './calendar.ts';

export const alertKinds = ['no_log_entry', 'no_open_task', 'channel_not_checked', 'budget_exceeded', 'backup_failed', 'backup_not_pulled'] as const;
export type AlertKind = (typeof alertKinds)[number];
export type Alert = { kind: AlertKind; id?: string; lastPulled?: string | null };

export type AlertBlock = {
  engagementId: string;
  stage: string;
  openTasks: number;
  latestLogDate: string | null;
  channels: readonly { channelId: string; lastCheckedDate: string | null }[];
};

const staleDays = 5;

export function alertsFor(blocks: readonly AlertBlock[], calendar: Calendar, overBudget: boolean): Alert[] {
  const alerts: Alert[] = [];
  for (const block of blocks) {
    if (block.stage !== 'active') continue;
    const stale = block.latestLogDate === null || businessDaysAfter(block.latestLogDate, calendar.today) >= staleDays;
    if (stale) alerts.push({ kind: 'no_log_entry', id: block.engagementId });
  }
  for (const block of blocks) {
    if (block.stage !== 'paused' && block.openTasks === 0) alerts.push({ kind: 'no_open_task', id: block.engagementId });
  }
  for (const block of blocks) {
    for (const channel of block.channels) {
      if (channel.lastCheckedDate === null || channel.lastCheckedDate < calendar.previousBusinessDay) alerts.push({ kind: 'channel_not_checked', id: channel.channelId });
    }
  }
  if (overBudget) alerts.push({ kind: 'budget_exceeded' });
  return alerts;
}
