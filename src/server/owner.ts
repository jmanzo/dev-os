import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import type Database from 'better-sqlite3';
import { applyMigrations } from '../core/db/migrate.ts';
import { openOwnedDatabase } from '../core/db/open-database.ts';
import { createCrmDomain } from '../core/crm/index.ts';
import { createEventStore, jsonLinesLog, shippedEventTypes } from '../core/events/index.ts';
import type { Domain, EventType, RejectionEntry } from '../core/events/index.ts';
import { timeZone } from './config.ts';
import type { OwnerConfig } from './config.ts';
import { join } from 'node:path';
import { createFamilies } from './auth/families.ts';
import { githubEndpoints } from './auth/github.ts';
import type { GithubEndpoints } from './auth/github.ts';
import { oauthRoutes, sessionVerifier } from './auth/oauth-routes.ts';
import type { AutomationTokens } from './auth/tokens.ts';
import { backupRoutes } from './backup-routes.ts';
import { createHttpServer } from './http.ts';
import { statusRoute } from './status-route.ts';
import { httpDoorRoutes } from './http-door.ts';
import { limits as defaultLimits } from './limits.ts';
import type { Limits } from './limits.ts';
import { mcpDoorRoutes } from './mcp-door.ts';
import { operations as defaultOperations } from './operations.ts';
import { loadProcess } from './process.ts';
import type { Operation } from './operations.ts';

export type OwnerOptions = {
  registry?: readonly EventType[];
  logRejection?: (entry: RejectionEntry) => void;
  operations?: readonly Operation[];
  limits?: Partial<Limits>;
  domain?: Domain | null;
  now?: () => Date;
  skillsDir?: string;
  tokens?: AutomationTokens;
  writeAccess?: (line: string) => void;
  github?: GithubEndpoints;
  commit?: string | null;
};

export type Owner = {
  port: number;
  stop(): Promise<void>;
  database: Database.Database;
  server: Server;
};

const migrationsDir = fileURLToPath(new URL('../../migrations', import.meta.url));

export async function startOwner(config: OwnerConfig, options: OwnerOptions = {}): Promise<Owner> {
  const limits: Limits = { ...defaultLimits, ...options.limits };
  const logRejection = options.logRejection ?? jsonLinesLog(config.logPath);
  const now = options.now ?? (() => new Date());
  const served = loadProcess(options.skillsDir);
  const database = openOwnedDatabase(config.databasePath);
  try {
    applyMigrations(database, migrationsDir);
    const store = createEventStore({
      db: database,
      registry: options.registry ?? shippedEventTypes,
      logRejection,
      now,
      ...(options.domain === null ? {} : { domain: options.domain ?? createCrmDomain(timeZone) }),
    });
    const context = {
      core: { store, db: database, now, timeZone, procedures: { standup: served.standup, closeTask: served.closeTask, workBlocks: served.workBlocks, endBlocks: served.endBlocks }, backupDir: config.backupDir, pullsPath: join(config.dataDir, 'pulls.json'), authRequired: config.auth !== null },
      operations: options.operations ?? defaultOperations,
      logRejection,
      process: served,
    };
    const auth = config.auth;
    const signIn = auth === null ? [] : oauthRoutes({ auth, families: createFamilies(join(config.dataDir, 'oauth-families.json'), now), now, github: options.github ?? githubEndpoints });
    const server = createHttpServer({
      routes: [
        ...signIn,
        ...httpDoorRoutes(context),
        ...mcpDoorRoutes(context),
        ...backupRoutes({ db: database, backupDir: config.backupDir, pullsPath: join(config.dataDir, 'pulls.json'), now, timeZone }),
        statusRoute(database, options.commit === undefined ? (process.env.DEVOS_COMMIT ?? null) : options.commit),
      ],
      logRejection,
      limits,
      auth,
      tokens: options.tokens ?? [],
      verifySession: auth === null ? () => false : sessionVerifier(auth, now),
      now,
      ...(options.writeAccess ? { writeAccess: options.writeAccess } : {}),
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen({ host: config.host, port: config.port, backlog: 511 }, () => {
        server.off('error', reject);
        resolve();
      });
    });
    const port = (server.address() as AddressInfo).port;

    async function stop(): Promise<void> {
      const closed = new Promise<void>((resolve) => server.close(() => { resolve(); }));
      server.closeIdleConnections();
      const grace = setTimeout(() => { server.closeAllConnections(); }, limits.shutdownGraceMs);
      await closed;
      clearTimeout(grace);
      database.close();
    }

    return { port, stop, database, server };
  } catch (error) {
    database.close();
    throw error;
  }
}
