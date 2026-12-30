import { execFile } from 'node:child_process';

export type SecretReader = (item: string) => Promise<string | null>;

export const readKeychain: SecretReader = (item) =>
  new Promise((resolve) => {
    execFile('security', ['find-generic-password', '-s', item, '-w'], { encoding: 'utf8' }, (error, stdout) => {
      const value = stdout.trim();
      resolve(error !== null || value === '' ? null : value);
    });
  });
