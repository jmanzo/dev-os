import Database from 'better-sqlite3';

export class OwnedError extends Error {
  readonly path: string;

  constructor(path: string) {
    super(`database is owned by another process: ${path}`);
    this.path = path;
  }
}

export function openDatabase(path: string): Database.Database {
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  return db;
}

function isBusy(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && String(error.code).startsWith('SQLITE_BUSY');
}

export function openOwnedDatabase(path: string): Database.Database {
  const db = new Database(path);
  try {
    db.pragma('busy_timeout = 0');
    db.pragma('locking_mode = EXCLUSIVE');
    db.pragma('journal_mode = WAL');
    db.exec('BEGIN EXCLUSIVE; COMMIT;');
    db.pragma('busy_timeout = 5000');
    db.pragma('foreign_keys = ON');
    return db;
  } catch (error) {
    db.close();
    if (isBusy(error)) throw new OwnedError(path);
    throw error;
  }
}

export function openCopyReadOnly(path: string): Database.Database {
  return new Database(path, { readonly: true, fileMustExist: true });
}
