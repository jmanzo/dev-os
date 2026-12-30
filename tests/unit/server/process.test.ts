import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { briefPrompt, loadProcess } from '../../../src/server/process.ts';

const folders: string[] = [];
const names = ['server-instructions.md', 'standup.md', 'close-task.md', 'prompt-standup.md', 'prompt-brief.md', 'cutover.md', 'work-blocks.md', 'end-blocks.md'];

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function skills(skip: string[] = []): string {
  const dir = mkdtempSync(join(tmpdir(), 'devos-unit-'));
  folders.push(dir);
  mkdirSync(join(dir, 'skills'));
  for (const name of names.filter((entry) => !skip.includes(entry))) writeFileSync(join(dir, 'skills', name), `  text of ${name}\n\n`);
  return join(dir, 'skills');
}

describe('loadProcess (R9, R12)', () => {
  test('returns the eight trimmed texts', () => {
    expect(loadProcess(skills())).toEqual({
      serverInstructions: 'text of server-instructions.md',
      standup: 'text of standup.md',
      closeTask: 'text of close-task.md',
      promptStandup: 'text of prompt-standup.md',
      promptBrief: 'text of prompt-brief.md',
      cutover: 'text of cutover.md',
      workBlocks: 'text of work-blocks.md',
      endBlocks: 'text of end-blocks.md',
    });
  });

  test('a missing file throws an error naming its path', () => {
    const dir = skills(['close-task.md']);
    expect(() => loadProcess(dir)).toThrow(join(dir, 'close-task.md'));
  });

  test('a missing cutover.md stops startup like the others', () => {
    const dir = skills(['cutover.md']);
    expect(() => loadProcess(dir)).toThrow(join(dir, 'cutover.md'));
  });

  test('a missing work-blocks.md or end-blocks.md stops startup too (spec 021)', () => {
    for (const name of ['work-blocks.md', 'end-blocks.md']) {
      const dir = skills([name]);
      expect(() => loadProcess(dir)).toThrow(join(dir, name));
    }
  });

  test('briefPrompt replaces every {engagement}', () => {
    expect(briefPrompt('Find {engagement} and again {engagement}.', 'tienda')).toBe('Find tienda and again tienda.');
  });
});
