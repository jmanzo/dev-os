import { describe, expect, test } from 'vitest';
import { measure, shortenBrief } from '../../../src/core/daily/shorten.ts';

const text = (n: number): string => 'ñ'.repeat(n);

type BriefInput = { documents: unknown[]; logEntries: unknown[]; documentsLeftOut?: number; logEntriesLeftOut?: number; [key: string]: unknown };

function brief(documents: number, logEntries: number, extra: Record<string, unknown> = {}): BriefInput {
  return {
    status: 'ok',
    today: '2026-11-25',
    engagementId: 'eng_1',
    version: 9,
    name: 'Tienda',
    stage: 'active',
    openTasks: [{ taskId: 'tsk_1', title: text(30) }],
    contacts: [{ contactId: 'con_1', name: 'Ana', channels: [{ channelId: 'chn_1', accessHint: text(30) }] }],
    notesInForce: [{ noteId: 'nte_1', text: text(40) }],
    logEntries: Array.from({ length: logEntries }, (_, index) => ({ sequence: 100 - index, text: text(100) })),
    documents: Array.from({ length: documents }, (_, index) => ({ documentId: `doc_${String(index)}`, path: `a/${String(index)}.md`, title: text(50) })),
    ...extra,
  };
}

describe('shortenBrief (data-model §7)', () => {
  test('a brief within the limit is returned unchanged', () => {
    const input = brief(5, 5);
    expect(shortenBrief(input, measure(input))).toBe(input);
  });

  test('step 1 drops the oldest document while more than 5 remain, measuring after each', () => {
    const input = brief(20, 10);
    const target = brief(18, 10);
    const out = shortenBrief(input, measure({ ...target, shortened: true, documentsLeftOut: 2 }));
    expect(out.documents).toHaveLength(18);
    expect(out.documents[17]).toEqual(input.documents[17]);
    expect(out.documentsLeftOut).toBe(2);
    expect(out.shortened).toBe(true);
    expect(out.logEntries).toHaveLength(10);
    expect(out).not.toHaveProperty('logEntriesLeftOut');
  });

  test('documentsLeftOut counts every registered document not listed, including those left out before', () => {
    const input = brief(20, 10, { documentsLeftOut: 5 });
    const out = shortenBrief(input, measure(brief(19, 10)) + 40);
    expect(out.documentsLeftOut).toBe(6);
  });

  test('step 2 drops the oldest log entry while more than 5 remain, and logEntriesLeftOut appears only then', () => {
    const input = brief(20, 10);
    const noDocs = brief(5, 8, { documentsLeftOut: 15, logEntriesLeftOut: 2 });
    const out = shortenBrief(input, measure({ ...noDocs, shortened: true }));
    expect(out.documents).toHaveLength(5);
    expect(out.logEntries).toHaveLength(8);
    expect(out.logEntriesLeftOut).toBe(2);
    expect(out.logEntries[0]).toEqual(input.logEntries[0]);
  });

  test('state, open tasks, contacts, channels and notes in force are never changed, even over the limit', () => {
    const input = brief(20, 10);
    const out = shortenBrief(input, 10);
    expect(out.openTasks).toEqual(input.openTasks);
    expect(out.contacts).toEqual(input.contacts);
    expect(out.notesInForce).toEqual(input.notesInForce);
    expect(out.documents).toHaveLength(5);
    expect(out.logEntries).toHaveLength(5);
    expect(out.shortened).toBe(true);
  });
});
