import { describe, expect } from 'vitest';
import { realisticBrief, realisticStandup, worstBrief, worstStandup } from '../../support/daily-fixtures.ts';
import { callIntent } from '../../support/intents.ts';
import { placeholderProcedures } from '../../../src/server/operations.ts';
import { test } from '../../support/work-folder.ts';

const points = (value: unknown): number => Array.from(JSON.stringify(value)).length;

describe('the standup read stays within its budget (SC-001, FR-021)', () => {
  test('the worst case is within 30,000 code points, shortened, with the day list whole and no alert', ({ dailyStore }) => {
    worstStandup(dailyStore);
    const result = callIntent(dailyStore, 'standup', {}) as unknown as { dayList: Record<string, unknown>[]; shortened?: boolean; doneToday: Record<string, unknown>[]; nextDue: Record<string, unknown>[]; waitingTasks: { count: number; engagements: string[] }; alerts?: unknown[]; procedure: string; workBlocks: string; engagements: unknown[] };
    const size = points(result);
    console.info(`worst-case standup: ${String(size)} code points (procedure ${String(result.procedure.length)})`);
    expect(size).toBeLessThanOrEqual(30_000);
    expect(result.shortened).toBe(true);
    expect(result.dayList).toHaveLength(24);
    for (const entry of result.dayList) expect(Object.keys(entry)).toEqual(expect.arrayContaining(['taskId', 'engagementId', 'engagement', 'version', 'title', 'level', 'dueDate']));
    expect(result.doneToday).toHaveLength(10);
    expect(result.nextDue).toHaveLength(5);
    for (const entry of [...result.doneToday, ...result.nextDue]) expect(Array.from(String(entry.title))).toHaveLength(120);
    expect(result.waitingTasks.count).toBe(12);
    expect(result.waitingTasks.engagements).toHaveLength(12);
    expect(result.alerts).toBeUndefined();
    expect(result.procedure).toBe(placeholderProcedures.standup);
    expect(placeholderProcedures.workBlocks).toHaveLength(2400);
    expect(result.workBlocks).toBe(placeholderProcedures.workBlocks);
    expect(result.engagements).toHaveLength(12);
  });

  test('the realistic case is within 30,000 and not shortened', ({ dailyStore }) => {
    realisticStandup(dailyStore);
    const result = callIntent(dailyStore, 'standup', {}) as unknown as { shortened?: boolean };
    const size = points(result);
    console.info(`realistic standup: ${String(size)} code points`);
    expect(size).toBeLessThanOrEqual(30_000);
    expect(result.shortened).toBeUndefined();
  });
});

describe('the brief stays within its budget (SC-001, FR-022)', () => {
  test('the worst case is within 15,000 code points and shortened', ({ dailyStore, workFolder }) => {
    const fixture = worstBrief(dailyStore, workFolder);
    const result = callIntent(dailyStore, 'engagement_brief', { engagementId: fixture.engagement.id }) as unknown as { shortened?: boolean; logEntries: unknown[]; documents: unknown[] };
    const size = points(result);
    console.info(`worst-case brief: ${String(size)} code points`);
    expect(size).toBeLessThanOrEqual(15_000);
    expect(result.shortened).toBe(true);
  });

  test('the realistic case comes back whole', ({ dailyStore, workFolder }) => {
    const fixture = realisticBrief(dailyStore, workFolder);
    const result = callIntent(dailyStore, 'engagement_brief', { engagementId: fixture.engagement.id }) as unknown as { shortened?: boolean; logEntries: unknown[]; documents: unknown[] };
    const size = points(result);
    console.info(`realistic brief: ${String(size)} code points`);
    expect(size).toBeLessThanOrEqual(15_000);
    expect(result.shortened).toBeUndefined();
    expect(result.logEntries).toHaveLength(10);
    expect(result.documents).toHaveLength(20);
  });
});
