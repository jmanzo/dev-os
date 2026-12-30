import { describe, expect, test } from 'vitest';
import { measure, shortenStandup } from '../../../src/core/daily/shorten.ts';

type Block = Record<string, unknown>;
type Result = { status: 'ok'; today: string; dayList: unknown[]; total: unknown; engagements: Block[]; alerts?: unknown[]; doneToday?: unknown[]; nextDue?: unknown[]; waitingTasks?: unknown; procedure: string; workBlocks: string };

const text = (length: number): string => 'ñ'.repeat(length);

function block(n: number, options: { tasks?: number; log?: number; stage?: string } = {}): Block {
  const tasks = Array.from({ length: options.tasks ?? 2 }, (_, index) => ({
    taskId: `tsk_${String(n * 100 + index + 1)}`,
    title: text(60),
    ...(index === 1 ? { dueDate: '2026-12-01' } : { dueDate: '2026-12-05' }),
  }));
  return {
    engagementId: `eng_${String(n)}`,
    name: `Cliente ${String(n)}`,
    stage: options.stage ?? 'active',
    version: n,
    tasks,
    latestLogEntry: { text: text(options.log ?? 400), date: '2026-11-24' },
    channels: [{ kind: 'engagement', id: `eng_${String(n)}`, version: n, channels: [{ channelId: `chn_${String(n)}`, name: 'slack', value: '#x' }] }],
    recurring: [{ noteId: `nte_${String(n)}`, text: 'Informe' }],
  };
}

function result(engagements: Block[], extra: Partial<Result> = {}): Result {
  return { status: 'ok', today: '2026-11-25', dayList: [{ taskId: 'tsk_1', level: 1 }], total: { estimate: 30 }, engagements, procedure: text(50), workBlocks: text(40), ...extra };
}

describe('measure', () => {
  test('counts code points of the JSON text', () => {
    expect(measure({ a: 'ñ😀' })).toBe(measure({ a: 'ab' }));
    expect(measure('😀')).toBe(3);
  });
});

describe('shortenStandup (data-model §7)', () => {
  const four = () => [block(1), block(2), block(3), block(4)];

  test('a result within the limit is returned unchanged, with no shortened', () => {
    const input = result(four());
    expect(shortenStandup(input, measure(input))).toEqual(input);
    expect(shortenStandup(input, measure(input))).not.toHaveProperty('shortened');
  });

  test('step 1 runs from the last full block up, one block at a time, and stops as soon as it fits', () => {
    const input = result(four());
    const both = structuredClone(input);
    for (const index of [3, 2]) {
      const target = both.engagements[index] as Block;
      target.otherTasks = { count: 2, nextAction: { taskId: `tsk_${String((index + 1) * 100 + 2)}`, dueDate: '2026-12-01' } };
      delete target.tasks;
    }
    const out = shortenStandup(input, measure({ ...both, shortened: true }));
    expect(out.shortened).toBe(true);
    expect(out).not.toHaveProperty('overBudget');
    expect(out.engagements.map((entry) => 'tasks' in entry)).toEqual([true, true, false, false]);
    expect(out.engagements[3]).toMatchObject({ otherTasks: { count: 2, nextAction: { taskId: 'tsk_402', dueDate: '2026-12-01' } } });
    expect(out.engagements.every((entry) => (entry.latestLogEntry as { text: string }).text.length === 400)).toBe(true);
  });

  test('step 2 cuts the log text to 280 code points and marks it, in the same order', () => {
    const input = result(four());
    const cutLast = structuredClone(input);
    for (const entry of cutLast.engagements) {
      entry.otherTasks = { count: 2, nextAction: { taskId: 'x' } };
      delete entry.tasks;
    }
    const last = cutLast.engagements[3]?.latestLogEntry as Block;
    last.text = text(280);
    last.cut = true;
    const out = shortenStandup(input, measure({ ...cutLast, shortened: true }) + 200);
    expect(out.engagements.map((entry) => (entry.latestLogEntry as { text: string; cut?: true }).cut)).toEqual([undefined, undefined, undefined, true]);
    expect(Array.from((out.engagements[3]?.latestLogEntry as { text: string }).text)).toHaveLength(280);
  });

  test('step 3 leaves the log entry out', () => {
    const input = result(four());
    const out = shortenStandup(input, 2200);
    expect(out.shortened).toBe(true);
    expect(out.engagements.some((entry) => JSON.stringify(entry.latestLogEntry) === '{"leftOut":true}')).toBe(true);
  });

  const parts = {
    doneToday: [{ taskId: 'tsk_7', engagement: 'Cliente 1', title: text(120) }],
    nextDue: [{ taskId: 'tsk_102', engagementId: 'eng_1', engagement: 'Cliente 1', title: text(120), dueDate: '2026-12-01' }],
    waitingTasks: { count: 2, engagements: ['Cliente 1', 'Cliente 2'] },
  };
  const withNotes = (): Block[] => four().map((entry, index) => ({ ...entry, recurring: [{ noteId: `nte_${String(index)}1`, text: text(280) }, { noteId: `nte_${String(index)}2`, text: text(140) }] }));
  const afterStep3 = (engagements: Block[]): Block[] =>
    engagements.map((entry, index) => {
      const next: Block = { ...entry, otherTasks: { count: 2, nextAction: { taskId: `tsk_${String((index + 1) * 100 + 2)}`, dueDate: '2026-12-01' } }, latestLogEntry: { leftOut: true } };
      delete next.tasks;
      return next;
    });
  const cutNotes = (entry: Block): Block => ({ ...entry, recurring: (entry.recurring as { noteId: string; text: string }[]).map((note) => (note.text.length > 140 ? { ...note, text: text(140), cut: true } : note)) });
  const leaveNotesOut = (entry: Block): Block => {
    const next: Block = { ...entry, recurringLeftOut: 2 };
    delete next.recurring;
    return next;
  };

  test('step 4 cuts the recurring notes over 140 code points, from the last block up, and stops as soon as it fits', () => {
    const input = result(withNotes(), parts);
    const expected = afterStep3(input.engagements).map((entry, index) => (index >= 2 ? cutNotes(entry) : entry));
    const out = shortenStandup(input, measure({ ...input, engagements: expected, shortened: true }));
    expect(out.engagements).toEqual(expected);
    expect(out).not.toHaveProperty('overBudget');
  });

  test('step 5 replaces the recurring notes with their number, after every note is cut', () => {
    const input = result(withNotes(), parts);
    const expected = afterStep3(input.engagements).map(cutNotes).map((entry, index) => (index === 3 ? leaveNotesOut(entry) : entry));
    const out = shortenStandup(input, measure({ ...input, engagements: expected, shortened: true }));
    expect(out.engagements).toEqual(expected);
    expect(out).not.toHaveProperty('overBudget');
  });

  test('a block with no recurring notes gets no recurringLeftOut', () => {
    const bare = block(1);
    delete bare.recurring;
    expect(shortenStandup(result([bare]), 10).engagements[0]).not.toHaveProperty('recurringLeftOut');
  });

  test('the day list, the three parts, total, channels, alerts, procedure and workBlocks are never changed', () => {
    const input = result(four(), { ...parts, alerts: [{ kind: 'no_log_entry', id: 'eng_1' }] });
    const out = shortenStandup(input, 10);
    expect(out.dayList).toEqual(input.dayList);
    expect(out.total).toEqual(input.total);
    expect(out.alerts).toEqual(input.alerts);
    expect(out.procedure).toBe(input.procedure);
    expect(out.workBlocks).toBe(input.workBlocks);
    expect(out.engagements.map((entry) => entry.channels)).toEqual(input.engagements.map((entry) => entry.channels));
    expect(out).toMatchObject(parts);
  });

  test('still over after step 5: shortened and overBudget', () => {
    const out = shortenStandup(result(four()), 10);
    expect(out).toMatchObject({ shortened: true, overBudget: true });
  });

  test('one-line blocks are never touched, and the input is not mutated', () => {
    const paused = { engagementId: 'eng_9', name: 'Pausado', stage: 'paused', version: 3, nextAction: { taskId: 'tsk_9', title: 'x' } };
    const input = result([...four(), paused]);
    const copy = structuredClone(input);
    const out = shortenStandup(input, 10);
    expect(out.engagements.at(-1)).toEqual(paused);
    expect(input).toEqual(copy);
  });

  test('alerts count toward the measured size: alerts alone over the limit shorten blocks to make room', () => {
    const base = result(four());
    const withAlerts = result(four(), { alerts: Array.from({ length: 20 }, (_, index) => ({ kind: 'channel_not_checked', id: `chn_${String(index)}` })) });
    const limit = measure(base) + 5;
    expect(shortenStandup(base, limit)).not.toHaveProperty('shortened');
    expect(shortenStandup(withAlerts, limit)).toHaveProperty('shortened', true);
  });
});
