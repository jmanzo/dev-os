import { ConfigError } from '../server/config.ts';
import { UnauthorizedError, UnreachableError } from './http-client.ts';
import type { SecretReader } from './keychain.ts';
import { ArchiveError } from './receipt.ts';

export class UsageError extends Error {}

export type Env = Readonly<Record<string, string | undefined>>;
export type CliDeps = { readSecret?: SecretReader };
export type Command = (args: readonly string[], env: Env, deps: CliDeps) => Promise<number>;

const usage = [
  'usage: devos <command>',
  '  import <manifest> --projects <folder> [--check]',
  '  freeze --projects <folder> --archive <folder> --date <YYYY-MM-DD>',
  '  restore <backup>',
  '  drill <backup> [--reads-changed]',
  '  history <list> [--check]',
  '  pull-backup [--dir <folder>]',
  '  check-paths',
].join('\n');

const commands: Readonly<Record<string, () => Promise<Command>>> = {
  import: async () => (await import('./import.ts')).runImport,
  freeze: async () => (await import('./freeze.ts')).runFreeze,
  restore: async () => (await import('./restore.ts')).runRestore,
  drill: async () => (await import('./drill.ts')).runDrill,
  history: async () => (await import('./history.ts')).runHistory,
  'pull-backup': async () => (await import('./pull-backup.ts')).runPullBackup,
  'check-paths': async () => (await import('./check-paths.ts')).runCheckPaths,
};

export async function main(argv: readonly string[], env: Env, deps: CliDeps = {}): Promise<number> {
  const [name, ...args] = argv;
  const load = name === undefined ? undefined : commands[name];
  if (load === undefined) {
    console.error(usage);
    return 1;
  }
  try {
    return await (await load())(args, env, deps);
  } catch (error) {
    if (error instanceof ConfigError && error.reason === 'missing_mac_token') {
      console.error(`devos: the Mac's token is missing from the Keychain (${error.value})`);
      return 2;
    }
    if (error instanceof ConfigError) {
      console.error(`devos: invalid configuration: ${error.reason}: ${error.value}`);
      return 2;
    }
    if (error instanceof UnreachableError) {
      console.error(`devos: cannot reach the server at ${error.url}`);
      return 4;
    }
    if (error instanceof UnauthorizedError) {
      console.error(`devos: the server rejected the credential (${error.url})`);
      return 5;
    }
    if (error instanceof ArchiveError) {
      console.log(`The DEV archive is not valid: ${error.message}. Nothing was touched.`);
      return 1;
    }
    if (error instanceof UsageError) {
      console.error(`devos: ${error.message}\n${usage}`);
      return 1;
    }
    throw error;
  }
}

if (import.meta.main) {
  void main(process.argv.slice(2), process.env).then((code) => {
    process.exitCode = code;
  });
}
