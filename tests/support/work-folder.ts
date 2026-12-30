import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test as base } from './crm-store.ts';

export type WorkFolder = {
  folder: string;
  outside: string;
  deepFile(length: number): string;
  deepFolder(length: number): string;
  cleanup(): void;
};

function segments(length: number, last: number): string[] {
  const parts: string[] = [];
  let remaining = length;
  while (remaining > last + 1) {
    const size = Math.min(100, remaining - last - 1 - 1);
    if (size < 1) break;
    parts.push('d'.repeat(size));
    remaining -= size + 1;
  }
  parts.push('f'.repeat(remaining));
  return parts;
}

export function makeWorkFolder(): WorkFolder {
  const folder = mkdtempSync(join(tmpdir(), 'devos-test-'));
  const outside = mkdtempSync(join(tmpdir(), 'devos-test-'));
  writeFileSync(join(folder, 'proposal.md'), '# Proposal\n');
  mkdirSync(join(folder, 'notes'));
  writeFileSync(join(folder, 'notes', 'summary.md'), '# Summary\n');
  mkdirSync(join(folder, 'drafts'));
  symlinkSync(join(folder, 'proposal.md'), join(folder, 'inside-link.md'));
  writeFileSync(join(outside, 'secret.md'), 'secret\n');
  symlinkSync(join(outside, 'secret.md'), join(folder, 'escape.md'));
  return {
    folder,
    outside,
    deepFile(length) {
      const parts = segments(length, 10);
      const relative = parts.join('/');
      if (Array.from(relative).length !== length) throw new Error(`deepFile: built ${String(relative.length)}, wanted ${String(length)}`);
      mkdirSync(join(folder, ...parts.slice(0, -1)), { recursive: true });
      writeFileSync(join(folder, ...parts), 'deep\n');
      return relative;
    },
    deepFolder(length) {
      const room = length - folder.length - 1;
      if (room < 1) throw new Error(`deepFolder: ${folder} is already ${String(folder.length)} long`);
      const parts = segments(room, 10);
      const path = join(folder, ...parts);
      if (Array.from(path).length !== length) throw new Error(`deepFolder: built ${String(path.length)}, wanted ${String(length)}`);
      mkdirSync(path, { recursive: true });
      return path;
    },
    cleanup() {
      rmSync(folder, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    },
  };
}

export const test = base.extend<{ workFolder: WorkFolder }>({
  workFolder: async ({}, use) => {
    const made = makeWorkFolder();
    try {
      await use(made);
    } finally {
      made.cleanup();
    }
  },
});
