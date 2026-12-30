import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export type ProcessTexts = {
  serverInstructions: string;
  standup: string;
  closeTask: string;
  promptStandup: string;
  promptBrief: string;
  cutover: string;
  workBlocks: string;
  endBlocks: string;
};

export const defaultSkillsDir = fileURLToPath(new URL('../../skills', import.meta.url));

const files: Readonly<Record<keyof ProcessTexts, string>> = {
  serverInstructions: 'server-instructions.md',
  standup: 'standup.md',
  closeTask: 'close-task.md',
  promptStandup: 'prompt-standup.md',
  promptBrief: 'prompt-brief.md',
  cutover: 'cutover.md',
  workBlocks: 'work-blocks.md',
  endBlocks: 'end-blocks.md',
};

export class MissingProcessFileError extends Error {
  readonly path: string;

  constructor(path: string) {
    super(`missing process file: ${path}`);
    this.path = path;
  }
}

function readText(path: string): string {
  try {
    return readFileSync(path, 'utf8').trim();
  } catch {
    throw new MissingProcessFileError(path);
  }
}

export function loadProcess(dir: string = defaultSkillsDir): ProcessTexts {
  return {
    serverInstructions: readText(join(dir, files.serverInstructions)),
    standup: readText(join(dir, files.standup)),
    closeTask: readText(join(dir, files.closeTask)),
    promptStandup: readText(join(dir, files.promptStandup)),
    promptBrief: readText(join(dir, files.promptBrief)),
    cutover: readText(join(dir, files.cutover)),
    workBlocks: readText(join(dir, files.workBlocks)),
    endBlocks: readText(join(dir, files.endBlocks)),
  };
}

export function briefPrompt(template: string, engagement: string): string {
  return template.split('{engagement}').join(engagement);
}
