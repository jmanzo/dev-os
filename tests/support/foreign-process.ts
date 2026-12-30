import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));

export type ForeignResult = { ok: true; count?: number } | { ok: false; code: string };

export function foreignOpen(path: string, action: 'read' | 'write'): Promise<ForeignResult> {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, ['tests/support/foreign-opener.ts', path, action], { cwd: root }, (error, stdout) => {
      if (error) reject(new Error(error.message));
      else resolve(JSON.parse(stdout) as ForeignResult);
    });
  });
}
