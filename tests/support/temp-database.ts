import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type Database from 'better-sqlite3';
import { test as base } from 'vitest';
import { applyMigrations } from '../../src/core/db/migrate.ts';
import { openDatabase } from '../../src/core/db/open-database.ts';

export type TempDatabase = { db: Database.Database; path: string };

const root = fileURLToPath(new URL('../..', import.meta.url));

function realPath(path: string): string {
  let existing = resolve(path);
  const missing: string[] = [];
  while (!existsSync(existing)) {
    missing.unshift(basename(existing));
    existing = dirname(existing);
  }
  return join(realpathSync(existing), ...missing);
}

export function openTestDatabase(path: string): Database.Database {
  const resolved = realPath(path);
  const dataFolder = realPath(join(root, 'data'));
  if (resolved === dataFolder || resolved.startsWith(dataFolder + sep)) {
    throw new Error(`refusing to open a database under data/: ${path}`);
  }
  return openDatabase(path);
}

export const test = base.extend<{ tempDatabase: TempDatabase }>({
  tempDatabase: async ({}, use) => {
    const folder = mkdtempSync(join(tmpdir(), 'devos-test-'));
    const path = join(folder, 'db.sqlite');
    const db = openTestDatabase(path);
    try {
      applyMigrations(db, join(root, 'migrations'));
      await use({ db, path });
    } finally {
      db.close();
      rmSync(folder, { recursive: true, force: true });
    }
  },
});
