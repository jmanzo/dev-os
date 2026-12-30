import { describe, expect, test } from 'vitest';
import { blockFor, channelGroups, nextAction, orderBlocks } from '../../../src/core/daily/blocks.ts';
import type { BlockInput, BuiltBlock, ChannelOwner, FullBlock } from '../../../src/core/daily/blocks.ts';
import type { DayEntry } from '../../../src/core/daily/day-list.ts';
import type { TaskState } from '../../../src/core/work/state.ts';

const zone = 'America/Bogota';
const today = '2026-11-25';
const names = (id: string): string => (id === 'con_2' ? 'Ana Example' : '');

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

function input(overrides: Partial<BlockInput> = {}): BlockInput {
  return { engagementId: 'eng_1', name: 'Tienda Ejemplo', stage: 'active', version: 12, tasks: [], logEntries: [], notesInForce: [], ...overrides };
}

const notToday = (): boolean => false;
const build = (value: BlockInput, onDayList: string[] = []) => blockFor(value, new Set(onDayList), zone, names, today);

describe('which stages get a full block (FR-011)', () => {
  test.each(['contacted', 'conversation', 'proposal', 'active', 'waiting'])('%s is a full block', (stage) => {
    expect(build(input({ stage })).block).toHaveProperty('tasks');
  });

  test.each(['identified', 'paused'])('%s is a one-line block with only the five fields', (stage) => {
    const later = task({ dueDate: '2026-12-01' });
    const { block } = build(input({ stage, tasks: [later], logEntries: [{ sequence: 1, text: 'x', taskId: null, storedAt: '2026-11-24T14:00:00.000Z' }] }));
    expect(block).toEqual({ engagementId: 'eng_1', name: 'Tienda Ejemplo', stage, version: 12, nextAction: { taskId: later.taskId, title: later.title, dueDate: '2026-12-01' } });
    expect(build(input({ stage })).block).toEqual({ engagementId: 'eng_1', name: 'Tienda Ejemplo', stage, version: 12 });
  });
});

describe('a full block', () => {
  test('holds the open tasks not on the day list in key order, the newest log entry and the recurring notes', () => {
    const onList = task({ dueDate: '2026-11-25' });
    const later = task({ dueDate: '2026-12-05', deadline: true, estimate: 60, waitingOn: 'con_2' });
    const sooner = task({ dueDate: '2026-12-01', estimate: 30 });
    const closed = task({ status: 'closed' });
    const { block } = build(
      input({
        tasks: [onList, later, sooner, closed],
        logEntries: [
          { sequence: 5, text: 'Primera', taskId: null, storedAt: '2026-11-20T14:00:00.000Z' },
          { sequence: 9, text: 'Última reunión con Ana', taskId: null, storedAt: '2026-11-25T03:30:00.000Z' },
        ],
        notesInForce: [
          { noteId: 'nte_1', noteKind: 'rule', text: 'Facturas en USD.' },
          { noteId: 'nte_2', noteKind: 'recurring', text: 'Informe cada viernes.' },
        ],
      }),
      [onList.taskId],
    );
    const full = block as FullBlock;
    expect(full.tasks.map((line) => line.taskId)).toEqual([sooner.taskId, later.taskId]);
    expect(full.tasks[1]).toEqual({ taskId: later.taskId, title: later.title, dueDate: '2026-12-05', deadline: true, estimate: 60, waitingOn: { contactId: 'con_2', name: 'Ana Example' } });
    expect(full.latestLogEntry).toEqual({ text: 'Última reunión con Ana', date: '2026-11-24' });
    expect(full.recurring).toEqual([{ noteId: 'nte_2', text: 'Informe cada viernes.' }]);
  });
});

describe('the next action (data-model §5)', () => {
  test('the earliest due date, ties by sequence', () => {
    const a = task({ dueDate: '2026-12-02' });
    const b = task({ dueDate: '2026-12-01' });
    const c = task({ dueDate: '2026-12-01' });
    expect(nextAction([a, b, c])?.taskId).toBe(b.taskId);
  });

  test('with no due date on any, the first added; with no open task, none', () => {
    const a = task();
    const b = task();
    expect(nextAction([b, a])?.taskId).toBe(a.taskId);
    expect(nextAction([a, task({ status: 'dropped' })])?.taskId).toBe(a.taskId);
    expect(nextAction([task({ status: 'closed' })])).toBeUndefined();
    expect(nextAction([])).toBeUndefined();
  });
});

describe('the order of blocks (FR-012)', () => {
  const entry = (engagementId: string): DayEntry => ({
    taskId: `tsk_${engagementId}`,
    engagementId,
    engagement: engagementId,
    version: 1,
    title: 't',
    level: 1,
    dueDate: null,
    deadline: false,
    estimate: null,
    waitingOn: null,
  });
  const built = (engagementId: string, name: string, stage = 'active', nextDue?: string): BuiltBlock => ({
    block: { engagementId, name, stage, version: 1, ...(stage === 'paused' || stage === 'identified' ? {} : { tasks: [], recurring: [] }) },
    ...(nextDue === undefined ? {} : { nextAction: { taskId: 't', title: 't', dueDate: nextDue } }),
  });

  test('day-list position first, then the next action date with none last, then name, then one-line blocks by name', () => {
    const blocks = [
      built('eng_a', 'Alfa', 'active', '2026-12-10'),
      built('eng_b', 'Beta'),
      built('eng_c', 'Cuarto', 'active', '2026-12-01'),
      built('eng_d', 'Delta', 'paused'),
      built('eng_e', 'Eco', 'identified'),
      built('eng_f', 'Foxtrot', 'active', '2026-12-01'),
      built('eng_g', 'Gamma', 'active'),
    ];
    const ordered = orderBlocks(blocks, [entry('eng_g'), entry('eng_b'), entry('eng_g')]);
    expect(ordered.map((block) => block.engagementId)).toEqual(['eng_g', 'eng_b', 'eng_c', 'eng_f', 'eng_a', 'eng_d', 'eng_e']);
  });

  test('an engagement with only lower-level tasks comes after one with a higher level, even if its name sorts first', () => {
    const ordered = orderBlocks([built('eng_a', 'Aaa'), built('eng_z', 'Zzz')], [{ ...entry('eng_z'), level: 1 }, { ...entry('eng_a'), level: 5 }]);
    expect(ordered.map((block) => block.name)).toEqual(['Zzz', 'Aaa']);
  });
});

describe('channels (FR-013)', () => {
  const toSecond = (instant: string): string => `${instant.slice(0, 19)}Z`;
  const channel = (n: number, extra: Partial<{ lastChecked: string | null; accessHint: string | null }> = {}) => ({
    channelId: `chn_${String(n)}`,
    name: 'slack',
    value: `#canal-${String(n)}`,
    accessHint: null,
    lastChecked: null,
    ...extra,
  });
  const engagementOwner = (n: number, channels = [channel(n)]): ChannelOwner => ({ kind: 'engagement', id: `eng_${String(n)}`, version: 10 + n, channels });
  const contactOwner = (n: number, channels = [channel(n + 50)]): ChannelOwner => ({ kind: 'contact', id: `con_${String(n)}`, version: 20 + n, channels });

  test('groups per owner: the engagement first, then each contact in link order, with each channel to the second', () => {
    const [groups] = channelGroups(
      [[engagementOwner(1, [channel(1, { lastChecked: '2026-11-24T14:03:22.517Z', accessHint: 'Admin en la bóveda' })]), contactOwner(2), contactOwner(3)]],
      toSecond,
      notToday,
    );
    expect(groups).toEqual([
      { kind: 'engagement', id: 'eng_1', version: 11, channels: [{ channelId: 'chn_1', name: 'slack', value: '#canal-1', lastChecked: '2026-11-24T14:03:22Z', accessHint: 'Admin en la bóveda' }] },
      { kind: 'contact', id: 'con_2', version: 22, channels: [{ channelId: 'chn_52', name: 'slack', value: '#canal-52' }] },
      { kind: 'contact', id: 'con_3', version: 23, channels: [{ channelId: 'chn_53', name: 'slack', value: '#canal-53' }] },
    ]);
  });

  test('a channel already listed by an earlier block is skipped, and an owner left with none is dropped', () => {
    const shared = contactOwner(7, [channel(57)]);
    const [first, second] = channelGroups([[engagementOwner(1), shared], [engagementOwner(2), shared]], toSecond, notToday);
    expect(first?.map((group) => group.id)).toEqual(['eng_1', 'con_7']);
    expect(second?.map((group) => group.id)).toEqual(['eng_2']);
  });

  test('an owner with no current channel has no group', () => {
    const [groups] = channelGroups([[engagementOwner(1, []), contactOwner(2, [])]], toSecond, notToday);
    expect(groups).toEqual([]);
  });
});
