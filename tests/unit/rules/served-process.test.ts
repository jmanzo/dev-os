import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { findHostNames } from '../../support/host-names.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const skills = join(root, 'skills');
const files = ['close-task.md', 'cutover.md', 'end-blocks.md', 'prompt-brief.md', 'prompt-standup.md', 'server-instructions.md', 'standup.md', 'work-blocks.md'];
const folders: string[] = [];

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function seeded(contents: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'devos-unit-'));
  folders.push(dir);
  mkdirSync(join(dir, 'skills'));
  for (const [name, text] of Object.entries(contents)) writeFileSync(join(dir, 'skills', name), text);
  return join(dir, 'skills');
}

const read = (dir: string, name: string): string => readFileSync(join(dir, name), 'utf8').trim();

function hostNamesIn(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => findHostNames(read(dir, name)).map((word) => `${name}: ${word}`));
}

function overCap(dir: string): string[] {
  const caps: Record<string, number> = { 'standup.md': 1900, 'close-task.md': 600, 'cutover.md': 3500, 'work-blocks.md': 2400, 'end-blocks.md': 450 };
  return Object.entries(caps).flatMap(([name, cap]) => {
    try {
      return Array.from(read(dir, name)).length > cap ? [name] : [];
    } catch {
      return [];
    }
  });
}

function missingPhrases(text: string, phrases: readonly string[]): string[] {
  return phrases.filter((phrase) => !text.includes(phrase));
}

const cutoverPhrases = ['import manifest', 'own product', 'Lo anterior', 'never cut', 'follow-up date', 'leftOut', 'bitacora.md', 'approves', 'Do not call `standup`', 'before any other write', 'instruction text'];
const standupPhrases007 = ['since the last standup', 'waiting engagement'];

const instructionPhrases = ['standup', 'engagement_brief', 'at that moment', 'close a meeting', 'before going on', 'estimate', 'English', 'approves', 'backup', 'password'];

const safetyRules = {
  'work-blocks.md': [
    'The owner approved these changes in advance',
    'Any event without that exact description is not a work block. Never change it',
    'Never change a block that has started',
    'If the time differs from the description, the owner moved it',
    'Leave it there',
    'delete it only when its task is closed or dropped',
    'past and moved blocks',
    'keep a block the owner moved, and tell him',
  ],
  'end-blocks.md': ['The owner approved this in advance', 'that have not started, even one the owner moved', 'Change no other event'],
};

const languageRules = {
  conversation: ['Talk to the owner in English, even when he writes in Spanish', 'Spanish only when he asks for it, and only in that session'],
  clientText: ['Write client-facing text in English'],
  records: ['Write every record in English, whatever the language of the conversation or the source', 'Keep names and quotes in their language'],
  stored: ['Show stored text as it is, without translating it', 'Reuse a service line, source or channel name exactly as it is stored'],
};

function languageSection(dir: string): string {
  const text = read(dir, 'server-instructions.md');
  const start = text.indexOf('## Language');
  return start === -1 ? '' : text.slice(start, text.indexOf('\n## ', start + 1));
}

function asksForSpanish(dir: string): string[] {
  return readdirSync(dir).filter((name) => /(?:talk to the owner|report|answer|write[^.]*) in spanish/i.test(read(dir, name).replace(/even when he writes in Spanish/g, '')));
}

function section(name: string, heading: string): string {
  const text = read(skills, name);
  const start = text.indexOf(heading);
  if (start === -1) return '';
  const end = text.indexOf('\n## ', start + 1);
  return text.slice(start, end === -1 ? undefined : end);
}

describe('the served process files (FR-028 to FR-033)', () => {
  test('exactly the eight files exist', () => {
    expect(readdirSync(skills).sort()).toEqual(files);
  });

  test('the rule bites: a host name in a file is reported with the file and the word', () => {
    expect(hostNamesIn(seeded({ 'standup.md': 'Check each channel, then open WhatsApp.' }))).toEqual(['standup.md: WhatsApp']);
    expect(hostNamesIn(seeded({ 'prompt-brief.md': 'ask Claude' }))).toEqual(['prompt-brief.md: Claude']);
  });

  test('no file names a host or an application', () => {
    expect(hostNamesIn(skills)).toEqual([]);
  });

  test('the rule bites: a 1,901-character standup fails', () => {
    expect(overCap(seeded({ 'standup.md': 'x'.repeat(1901) }))).toEqual(['standup.md']);
    expect(overCap(seeded({ 'standup.md': 'x'.repeat(1900), 'close-task.md': 'y'.repeat(601) }))).toEqual(['close-task.md']);
    expect(overCap(seeded({ 'work-blocks.md': 'x'.repeat(2401) }))).toEqual(['work-blocks.md']);
    expect(overCap(seeded({ 'end-blocks.md': 'x'.repeat(451) }))).toEqual(['end-blocks.md']);
  });

  test('standup.md is at most 1,900 characters, close-task.md 600, work-blocks.md 2,400 and end-blocks.md 450', () => {
    expect(overCap(skills)).toEqual([]);
  });

  test('the rule bites: a copy of the instructions without "backup" fails, naming the phrase', () => {
    const text = read(skills, 'server-instructions.md').replace(/backup/g, 'copy');
    expect(missingPhrases(text, instructionPhrases)).toEqual(['backup']);
  });

  test('server-instructions.md holds every trigger, language rule and guard', () => {
    expect(missingPhrases(read(skills, 'server-instructions.md'), instructionPhrases)).toEqual([]);
  });

  test('the rule bites: a copy with the old language line fails (spec 020)', () => {
    const dir = seeded({ 'server-instructions.md': '## Language\n\n- Talk to the owner in Spanish.\n- Write client-facing text in English.\n\n## Guards\n' });
    expect(asksForSpanish(dir)).toEqual(['server-instructions.md']);
    expect(missingPhrases(languageSection(dir), languageRules.conversation)).toEqual(languageRules.conversation);
  });

  test('the conversation is in English, with Spanish only on request (spec 020, FR-001)', () => {
    expect(missingPhrases(languageSection(skills), [...languageRules.conversation, ...languageRules.clientText])).toEqual([]);
    expect(asksForSpanish(skills)).toEqual([]);
  });

  test('records are in English, and stored text is shown and reused as it is (spec 020, FR-002 and FR-003)', () => {
    expect(missingPhrases(languageSection(skills), [...languageRules.records, ...languageRules.stored])).toEqual([]);
  });

  test('the cutover titles a follow-up in English and waits for the drill to print `same` (spec 020, FR-006)', () => {
    const text = read(skills, 'cutover.md');
    expect(missingPhrases(text, ['"Follow up with <contact>:', 'until the drill prints `same`'])).toEqual([]);
    expect(text).not.toMatch(/Spanish|Seguimiento|`igual`/);
  });

  test('"standup" and "status" work in any language, and a question about one client is neither (spec 019)', () => {
    const lines = read(skills, 'server-instructions.md').split('\n');
    const standup = lines.find((entry) => entry.includes('says "standup"')) ?? '';
    const status = lines.find((entry) => entry.includes('says "status"')) ?? '';
    expect(missingPhrases(standup, ['in any language', 'call `standup`', 'follow the procedure'])).toEqual([]);
    expect(missingPhrases(status, ['in any language', 'call `standup`', 'Answer', 'Do not check his calendar or the channels again', 'one client is not this trigger'])).toEqual([]);
    const text = read(skills, 'standup.md');
    expect(text.split('\n')[0]).toContain('status, go straight to Answer');
    expect(text.slice(text.indexOf('## Answer'))).toMatch(/`doneToday` first.*`dayList`/);
  });

  test('a new client is searched first and then registered, and nothing mentions leads or prospecting', () => {
    const text = read(skills, 'server-instructions.md');
    const line = text.split('\n').find((entry) => entry.includes('`add_engagement`')) ?? '';
    expect(line.indexOf('`search`')).toBeGreaterThan(0);
    expect(line.indexOf('`search`')).toBeLessThan(line.indexOf('`add_engagement`'));
    expect(text).toContain('NDA');
    expect(text).not.toMatch(/\blead|touch|prospect/i);
  });

  test('standup.md holds the 9 steps in order', () => {
    const text = read(skills, 'standup.md');
    const marks = ['day list', 'calendar', '`lastChecked`', 'before going on', '`mark_channel_checked`', '`total.estimate`', '`recurring`', '`workBlocks`', 'Wait for'];
    const positions = marks.map((mark) => text.indexOf(mark));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    const steps = text.slice(0, text.indexOf('## Answer')).split('\n').filter((line) => /^\d+\. /.test(line));
    expect(steps.map((line) => line.slice(0, 2))).toEqual(['1.', '2.', '3.', '4.', '5.', '6.', '7.', '8.', '9.']);
    expect(steps[1]).toContain('next 6 work days');
    expect(steps[5]).toContain('not counting work blocks as busy');
    expect(steps[7]).toContain('`workBlocks`');
    expect(missingPhrases(steps[8] ?? '', ['changed in the calendar', 'Wait for'])).toEqual([]);
    expect(missingPhrases(text, ['alerts', 'meeting notes', '`accessHint`', 'final day list', 'free time', 'end of the list'])).toEqual([]);
  });

  test('standup.md ends with the Answer: its fields in order, no other alert, and the next task last (spec 019)', () => {
    const text = read(skills, 'standup.md');
    const start = text.indexOf('## Answer');
    expect(start).toBeGreaterThan(text.indexOf('Wait for'));
    const answer = text.slice(start);
    const marks = ['`dayList`', '`waitingOn`', '`waitingTasks`', '`nextDue`: due date', '`checkedToday`', 'Show no other alert', 'the next task'];
    expect(missingPhrases(answer, marks)).toEqual([]);
    const positions = marks.map((mark) => answer.indexOf(mark));
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(answer.split('\n').filter((line) => /^\d\. /.test(line)).at(-1)).toContain('the next task');
  });

  test('the Next due item says what to show when nothing is due later (spec 019)', () => {
    const item = read(skills, 'standup.md').split('\n').find((line) => line.includes('"Next due", a table')) ?? '';
    expect(item).toContain('Without `nextDue`, one line says nothing is due later');
  });

  test('step 5 refreshes the parts when something was recorded and no channel was marked (spec 019, FR-009)', () => {
    const step = read(skills, 'standup.md').split('\n').find((line) => line.startsWith('5. Mark the channels')) ?? '';
    expect(step).toContain('If you record more after it, or marked none, call `standup` again');
  });

  test('a task that a reply unblocks also stops waiting, so that the core lists it (spec 019)', () => {
    const last = read(skills, 'standup.md').trimEnd().split('\n').at(-1) ?? '';
    expect(last).toContain('propose today as its due date and clear its `waitingOn`');
  });

  test('close-task.md holds the next task with its waiting on, the empty openTasks case and approval', () => {
    expect(missingPhrases(read(skills, 'close-task.md'), ['next task', 'waiting on', '`openTasks`', 'approval'])).toEqual([]);
  });

  test('prompt-brief.md holds the argument, the tool and the latest standup', () => {
    expect(missingPhrases(read(skills, 'prompt-brief.md'), ['{engagement}', 'engagement_brief', 'latest standup'])).toEqual([]);
  });

  test('prompt-standup.md asks for the standup and nothing else', () => {
    expect(missingPhrases(read(skills, 'prompt-standup.md'), ['`standup`'])).toEqual([]);
  });

  test('the rule bites: a 3,501-character cutover fails', () => {
    expect(overCap(seeded({ 'cutover.md': 'x'.repeat(3501) }))).toEqual(['cutover.md']);
  });

  test('the rule bites: a cutover without "never cut" fails, naming the phrase', () => {
    const text = read(skills, 'cutover.md').replace(/never cut/g, 'do not trim');
    expect(missingPhrases(text, cutoverPhrases)).toEqual(['never cut']);
  });

  test('cutover.md is at most 3,500 characters and holds its eleven key phrases in order', () => {
    const text = read(skills, 'cutover.md');
    expect(Array.from(text).length).toBeLessThanOrEqual(3500);
    expect(missingPhrases(text, cutoverPhrases)).toEqual([]);
    const positions = cutoverPhrases.map((phrase) => text.indexOf(phrase));
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(findHostNames(text)).toEqual([]);
  });

  test('standup.md holds the two rules carried over from the old process', () => {
    expect(missingPhrases(read(skills, 'standup.md'), standupPhrases007)).toEqual([]);
  });

  test('work-blocks.md holds the event and its exact description (spec 021, FR-002)', () => {
    const event = section('work-blocks.md', '## The event');
    expect(missingPhrases(event, ['`Engagement · Task`', 'Private, busy', 'no guests, reminders or notifications', '`America/Bogota`', 'only the task ID', '`tsk_12 2026-12-28 09:00-10:00`'])).toEqual([]);
  });

  test('work-blocks.md says which tasks get a block (spec 021, FR-004)', () => {
    const tasks = section('work-blocks.md', '## Which tasks');
    expect(missingPhrases(tasks, ['Open', 'without `waitingOn`', 'with an estimate', 'overdue or due within the horizon', '`paused` or `identified`', 'propose one'])).toEqual([]);
  });

  test('work-blocks.md gives the placing one answer (spec 021, FR-003 and FR-005 to FR-007)', () => {
    const placing = section('work-blocks.md', '## Placing');
    expect(missingPhrases(placing, ['6 work days counting today', 'Monday to Saturday', '9:00 to 17:00', 'never in the past', 'Busy events', 'multiple of 5 minutes', 'under 30 minutes', 'propose a new total estimate', 'end after their due date', 'do not fit'])).toEqual([]);
    expect(placing).toMatch(/`dayList` as returned, then earliest due date, deadlines first, lowest ID/);
  });

  test('work-blocks.md says when to plan, what a shortened standup needs and what to do if the calendar fails (spec 021, FR-001 and FR-008)', () => {
    const when = section('work-blocks.md', '## When');
    expect(missingPhrases(when, ['planning step', 'replan', 'change only what differs', 'no longer qualifies', '`otherTasks`', '`engagement_brief`', 'If the calendar fails, go on with the work'])).toEqual([]);
    expect(missingPhrases(read(skills, 'work-blocks.md'), ['without asking', 'show him what changed'])).toEqual([]);
  });

  test('a task that fits only in part gets the part that fits, and the owner is told the minutes that do not (spec 021, SC-001)', () => {
    expect(section('work-blocks.md', '## Placing')).toContain('Block what fits. Tell the owner which tasks end after their due date and the minutes that do not fit.');
  });

  test('a shortened standup reads the brief also when the next action is overdue (spec 021, SC-001)', () => {
    expect(section('work-blocks.md', '## When')).toContain('`otherTasks` with a `nextAction` overdue or due in the horizon');
  });

  test('"replan" is a trigger, and "status" stays as it was (spec 021, FR-001)', () => {
    const lines = read(skills, 'server-instructions.md').split('\n');
    expect(missingPhrases(lines.find((line) => line.includes('replan')) ?? '', ['call `standup`', 'only its `workBlocks`'])).toEqual([]);
    expect(lines).toContain('- When the owner says "status", or asks how his day is going, in any language, call `standup` and give only the Answer its procedure describes. Do not check his calendar or the channels again. A question about one client is not this trigger.');
  });

  test('end-blocks.md deletes the future blocks of the task and nothing else (spec 021, FR-001 and FR-009)', () => {
    const text = read(skills, 'end-blocks.md');
    expect(missingPhrases(text, ['Delete the work blocks of this task that have not started', 'whose description is only its ID and a time', '`tsk_12 2026-12-28 09:00-10:00`', 'Change no other event', 'no notification', 'If the calendar fails, say so and go on'])).toEqual([]);
  });

  test('a task added or changed touches only its own blocks, and waits for the planning step in a standup (spec 021, FR-001)', () => {
    const line = section('work-blocks.md', '## When').split('\n').find((entry) => entry.includes('A task added or changed')) ?? '';
    expect(missingPhrases(line, ['only its own blocks', 'Before the planning step of a standup, wait for it'])).toEqual([]);
  });

  test('a task that no longer qualifies loses its blocks, but an open one keeps a moved block, also when it is changed (spec 021, FR-009)', () => {
    const lines = section('work-blocks.md', '## When').split('\n').filter((entry) => entry.includes('no longer qualifies'));
    expect(lines).toEqual(['- In both cases, if a task no longer qualifies, delete its blocks. If it is still open, keep a block the owner moved, and tell him.']);
  });

  test('the rule bites: a copy without the rule on blocks that have started fails (spec 021)', () => {
    const rule = 'Never change a block that has started';
    const dir = seeded({ 'work-blocks.md': read(skills, 'work-blocks.md').replace(rule, 'Move any block') });
    expect(missingPhrases(read(dir, 'work-blocks.md'), safetyRules['work-blocks.md'])).toEqual([rule]);
  });

  test('both texts protect past blocks, moved blocks and every other event (spec 021, FR-009 and FR-012)', () => {
    for (const [name, rules] of Object.entries(safetyRules)) expect(missingPhrases(read(skills, name), rules)).toEqual([]);
  });

  test('a block takes time only when the plan cannot move it (spec 021, FR-005 and FR-009)', () => {
    expect(section('work-blocks.md', '## Placing')).toContain('Busy events that are not work blocks, and blocks that have started or that the owner moved, take time');
    expect(section('work-blocks.md', '## When')).toContain('every other block takes time');
  });

  test('a missing estimate waits for the owner, and a calendar failure names what was changed (spec 021, FR-004 and FR-008)', () => {
    expect(section('work-blocks.md', '## Which tasks')).toContain('block the task once the owner confirms it');
    expect(section('work-blocks.md', '## Placing')).toContain('block the rest once he confirms it');
    expect(section('work-blocks.md', '## When')).toContain('say what was changed and what was not');
  });
});
