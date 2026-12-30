import type Database from 'better-sqlite3';

export function perDatabase<T>(build: (db: Database.Database) => T): (db: Database.Database) => T {
  const cache = new WeakMap<Database.Database, T>();
  return (db) => {
    let found = cache.get(db);
    if (found === undefined) {
      found = build(db);
      cache.set(db, found);
    }
    return found;
  };
}
