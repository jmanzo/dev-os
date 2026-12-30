import { expect } from 'vitest';
import { intentStep, setUp } from './work-scenarios.ts';
import type { Scenario } from './scenario.ts';

const now = '2026-11-25T14:00:00.000Z';

const laterParts = {
  nextDue: [{ taskId: 'tsk_6', engagementId: 'eng_4', engagement: 'Store rebuild', title: 'Revisar el tema', dueDate: '2026-12-05', estimate: 60 }],
  waitingTasks: { count: 1, engagements: ['Store rebuild'] },
};

export const dailyScenarios: Scenario[] = [
  {
    name: 'the standup lists two tasks due today, the estimated one first',
    domain: 'crm',
    now,
    steps: [
      ...setUp('k-d-standup'),
      intentStep('add_task', 'k-d-standup-1', 5, { title: 'Enviar cotización revisada', dueDate: '2026-11-25', estimate: 30 }, { status: 'accepted', taskId: 'tsk_6' }),
      intentStep('add_task', 'k-d-standup-2', 6, { title: 'Llamar a Ana', dueDate: '2026-11-25' }, { status: 'accepted', taskId: 'tsk_7' }),
      {
        call: 'standup',
        input: {},
        expect: {
          status: 'ok',
          today: '2026-11-25',
          dayList: [
            { taskId: 'tsk_6', level: 5, estimate: 30, dueDate: '2026-11-25' },
            { taskId: 'tsk_7', level: 5, dueDate: '2026-11-25' },
          ],
          total: { estimate: 30, withoutEstimate: 1 },
        },
      },
      { call: 'standup', input: { date: '2026-11-25' }, expect: { status: 'rejected', reason: 'invalid', field: 'date', rule: 'not_defined' } },
    ],
  },
  {
    name: 'mark_channel_checked returns the day list and the channels still not checked',
    domain: 'crm',
    now,
    steps: [
      ...setUp('k-d-mark'),
      intentStep('add_task', 'k-d-mark-1', 5, { title: 'Llegó una petición', dueDate: '2026-11-25', estimate: 20 }, { status: 'accepted', taskId: 'tsk_6' }),
      {
        call: 'mark_channel_checked',
        input: { idempotencyKey: 'k-d-mark-check', checks: [{ subject: { kind: 'contact', id: 'con_2' }, version: 3, channelIds: ['chn_3'] }] },
        expect: {
          status: 'accepted',
          dayList: [{ taskId: 'tsk_6', level: 5, estimate: 20 }],
          total: { estimate: 20 },
        },
      },
      {
        call: 'mark_channel_checked',
        input: { idempotencyKey: 'k-d-mark-stale', checks: [{ subject: { kind: 'contact', id: 'con_2' }, version: 1, channelIds: ['chn_3'] }] },
        expect: { status: 'rejected', reason: 'stale' },
      },
    ],
  },
  {
    name: 'the standup and mark_channel_checked return Next due and the waiting summary',
    domain: 'crm',
    now,
    steps: [
      ...setUp('k-d-parts', { stage: 'active' }),
      intentStep('add_task', 'k-d-parts-1', 5, { title: 'Revisar el tema', dueDate: '2026-12-05', estimate: 60 }, { status: 'accepted', taskId: 'tsk_6' }),
      intentStep('add_task', 'k-d-parts-2', 6, { title: 'Recibir el logo', waitingOn: 'con_2' }, { status: 'accepted', taskId: 'tsk_7' }),
      { call: 'standup', input: {}, expect: { status: 'ok', dayList: [], ...laterParts } },
      {
        call: 'mark_channel_checked',
        input: { idempotencyKey: 'k-d-parts-check', checks: [{ subject: { kind: 'contact', id: 'con_2' }, version: 3, channelIds: ['chn_3'] }] },
        expect: { status: 'accepted', dayList: [], ...laterParts },
      },
    ],
  },
  {
    name: 'the engagement brief reads one engagement by its exact ID',
    domain: 'crm',
    now,
    steps: [
      ...setUp('k-d-brief'),
      intentStep('add_task', 'k-d-brief-1', 5, { title: 'Enviar cotización revisada', dueDate: '2026-11-25', deadline: true, estimate: 30 }, { status: 'accepted', taskId: 'tsk_6' }),
      intentStep('add_log_entry', 'k-d-brief-2', 6, { text: 'Reunión con Ana.', taskId: 'tsk_6' }, { status: 'accepted' }),
      {
        call: 'engagement_brief',
        input: { engagementId: 'eng_4' },
        expect: {
          status: 'ok',
          today: '2026-11-25',
          engagementId: 'eng_4',
          version: 7,
          name: 'Store rebuild',
          openTasks: [{ taskId: 'tsk_6', level: 1, estimate: 30 }],
          contacts: [{ contactId: 'con_2', name: 'Ana Example', engagementRole: 'client' }],
          logEntries: [{ sequence: 7, text: 'Reunión con Ana.', date: '2026-11-25' }],
        },
      },
      { call: 'engagement_brief', input: { engagementId: 'eng_999' }, expect: { status: 'rejected', reason: 'invalid', field: 'engagementId', rule: 'not_found' } },
    ],
  },
  {
    name: 'close_task carries the close procedure, and a rejected close does not',
    domain: 'crm',
    now,
    steps: [
      ...setUp('k-d-close'),
      intentStep('add_task', 'k-d-close-1', 5, { title: 'Enviar cotización revisada' }, { status: 'accepted', taskId: 'tsk_6' }),
      intentStep('close_task', 'k-d-close-bad', 6, { taskId: 'tsk_6' }, { status: 'rejected', reason: 'invalid', field: 'summary', rule: 'missing' }),
      intentStep(
        'close_task',
        'k-d-close-2',
        6,
        { taskId: 'tsk_6', summary: 'Envié la cotización.' },
        { status: 'accepted', version: 8, openTasks: [], procedure: expect.stringContaining('openTasks') as unknown as string, workBlocks: expect.stringContaining('Delete the work blocks') as unknown as string },
      ),
    ],
  },
  {
    name: 'a task added, changed and dropped carries the rule for its work blocks',
    domain: 'crm',
    now,
    steps: [
      ...setUp('k-d-blocks'),
      intentStep('add_task', 'k-d-blocks-1', 5, { title: 'Send the report', estimate: 30 }, { status: 'accepted', taskId: 'tsk_6', workBlocks: expect.stringContaining('## Placing') as unknown as string }),
      intentStep('change_task', 'k-d-blocks-2', 6, { taskId: 'tsk_6', estimate: 60 }, { status: 'accepted', workBlocks: expect.stringContaining('## Placing') as unknown as string }),
      intentStep('drop_task', 'k-d-blocks-3', 7, { taskId: 'tsk_6', reason: 'Not needed.' }, { status: 'accepted', workBlocks: expect.stringContaining('Delete the work blocks') as unknown as string }),
    ],
  },
  {
    name: 'a standup whose backup folder cannot be written returns backup_failed',
    domain: 'crm',
    now,
    backupBlocked: true,
    steps: [
      ...setUp('k-d-backup'),
      {
        call: 'standup',
        input: {},
        expect: { status: 'ok', today: '2026-11-25', alerts: expect.arrayContaining([{ kind: 'backup_failed' }]) as unknown as unknown[] },
      },
    ],
  },
];
