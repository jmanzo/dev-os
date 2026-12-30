import type Database from 'better-sqlite3';
import { jsonResponse } from './http.ts';
import type { Route } from './http.ts';

export function statusRoute(db: Database.Database, commit: string | null): Route {
  return {
    method: 'GET',
    callers: 'tokens',
    match: (path) => (path === '/status' ? {} : null),
    handle() {
      const counts = db.prepare<[], { events: number; lastSequence: number }>('SELECT count(*) AS events, COALESCE(MAX(sequence), 0) AS lastSequence FROM event').get();
      const migrations = db
        .prepare<[], { number: number; name: string }>('SELECT number, name FROM schema_migration ORDER BY number')
        .all()
        .map((row) => `${String(row.number).padStart(4, '0')}_${row.name}`);
      return jsonResponse(200, { events: counts?.events ?? 0, lastSequence: counts?.lastSequence ?? 0, migrations, commit });
    },
  };
}
