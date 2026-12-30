import { fileURLToPath } from 'node:url';
import { OwnedError } from '../core/db/open-database.ts';
import { readAutomationTokens } from './auth/tokens.ts';
import { ConfigError, readConfig } from './config.ts';
import { failureLine } from './http.ts';
import { startOwner } from './owner.ts';
import { MissingProcessFileError } from './process.ts';
import type { OwnerOptions } from './owner.ts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

export async function runOwnerCli(env: Record<string, string | undefined>, options?: OwnerOptions): Promise<void> {
  const tokens = options?.tokens ?? readAutomationTokens(env);
  try {
    const config = readConfig(env, repoRoot);
    const owner = await startOwner(config, { ...options, tokens });
    const host = config.host.includes(':') ? `[${config.host}]` : config.host;
    console.log(`devos: listening on http://${host}:${String(owner.port)}`);
    const shutdown = (): void => {
      void owner.stop().then(
        () => process.exit(0),
        (error: unknown) => {
          console.error(failureLine(error));
          process.exit(1);
        },
      );
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`devos: ${error.reason}: ${error.value}`);
      process.exit(2);
    }
    if (error instanceof OwnedError) {
      console.error(`devos: database is owned by another process: ${error.path}`);
      process.exit(3);
    }
    if (error instanceof MissingProcessFileError) {
      console.error(`devos: missing process file: ${error.path}`);
      process.exit(1);
    }
    console.error(failureLine(error));
    process.exit(1);
  }
}

if (import.meta.main) void runOwnerCli(process.env);
