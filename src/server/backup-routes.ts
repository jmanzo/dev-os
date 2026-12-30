import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { isBackupName, latestBackup, sha256Of, takeBackupNow } from '../core/daily/backup.ts';
import { writePulls } from '../core/daily/pulls.ts';
import { jsonResponse } from './http.ts';
import type { Route } from './http.ts';
import { invalid } from './operations.ts';

export type BackupRoutesOptions = { db: Database.Database; backupDir: string; pullsPath: string; now: () => Date; timeZone: string };

function names(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

export function backupRoutes(options: BackupRoutesOptions): Route[] {
  return [
    {
      method: 'POST',
      callers: 'tokens',
      match: (path) => (path === '/backups' ? {} : null),
      handle() {
        const taken = takeBackupNow(options.db, options.backupDir, options.now(), options.timeZone);
        return taken.status === 'taken' ? jsonResponse(200, taken) : jsonResponse(500, { status: 'failed', reason: 'not_stored' });
      },
    },
    {
      method: 'GET',
      callers: 'tokens',
      match: (path) => (path === '/backups/latest' ? {} : null),
      handle() {
        const name = latestBackup(names(options.backupDir));
        if (name === null) return jsonResponse(404, invalid('backup', 'not_found'));
        const bytes = readFileSync(join(options.backupDir, name));
        return {
          status: 200,
          headers: {
            'content-type': 'application/vnd.sqlite3',
            'x-devos-backup-name': name,
            'x-devos-backup-sha256': createHash('sha256').update(bytes).digest('hex'),
            'cache-control': 'no-store',
          },
          body: bytes,
        };
      },
    },
    {
      method: 'POST',
      callers: 'tokens',
      match: (path) => (path === '/backups/pulled' ? {} : null),
      handle(request) {
        const body = request.body as { name?: unknown; sha256?: unknown } | null;
        const name = typeof body?.name === 'string' ? body.name : '';
        const path = join(options.backupDir, name);
        if (!isBackupName(name) || !existsSync(path)) return jsonResponse(422, invalid('name', 'not_found'));
        if (typeof body?.sha256 !== 'string' || sha256Of(path) !== body.sha256) return jsonResponse(422, invalid('sha256', 'mismatch'));
        const pulledAt = options.now().toISOString();
        writePulls(options.pullsPath, { name, sha256: body.sha256, pulledAt });
        return jsonResponse(200, { status: 'recorded', pulledAt });
      },
    },
  ];
}
