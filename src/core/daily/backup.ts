import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { dateIn } from './calendar.ts';

export type BackupStatus = { status: 'taken' | 'exists' | 'failed' };
export type TakenNow = { status: 'taken'; name: string; sha256: string; bytes: number } | { status: 'failed' };

const namePattern = /^devos-(\d{4}-\d{2}-\d{2})(?:T(\d{6}))?\.sqlite$/;
const keptDays = 30;
const dayMs = 86_400_000;

export function backupName(today: string): string {
  return `devos-${today}.sqlite`;
}

export function isBackupName(name: string): boolean {
  return namePattern.test(name);
}

export function onDemandName(instant: Date, timeZone: string): string {
  const time = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(instant).replaceAll(':', '');
  return `devos-${dateIn(instant, timeZone)}T${time}.sqlite`;
}

function sortKey(name: string): string | null {
  const match = namePattern.exec(name);
  return match ? `${match[1] ?? ''}T${match[2] ?? '000000'}` : null;
}

export function latestBackup(names: readonly string[]): string | null {
  let best: { name: string; key: string } | null = null;
  for (const name of names) {
    const key = sortKey(name);
    if (key !== null && (best === null || key > best.key)) best = { name, key };
  }
  return best?.name ?? null;
}

export function oldestBackupDate(names: readonly string[]): string | null {
  const dates = names.flatMap((name) => {
    const date = namePattern.exec(name)?.[1];
    return date === undefined ? [] : [date];
  });
  return dates.length === 0 ? null : dates.reduce((oldest, date) => (date < oldest ? date : oldest));
}

export function sha256Of(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / dayMs;
}

export function backupsToRemove(names: readonly string[], today: string): string[] {
  return names.filter((name) => {
    const date = namePattern.exec(name)?.[1];
    return date !== undefined && dayNumber(today) - dayNumber(date) > keptDays;
  });
}

function removeIfPossible(path: string): void {
  try {
    rmSync(path, { force: true });
  } catch {
    return;
  }
}

function pruneIfPossible(dir: string, today: string): void {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of backupsToRemove(names, today)) removeIfPossible(join(dir, name));
}

export function takeBackupNow(db: Database.Database, dir: string, instant: Date, timeZone: string): TakenNow {
  const name = onDemandName(instant, timeZone);
  const path = join(dir, name);
  const partial = `${path}.partial`;
  let bytes: Buffer;
  try {
    mkdirSync(dir, { recursive: true });
    rmSync(partial, { force: true });
    rmSync(path, { force: true });
    db.prepare('VACUUM INTO ?').run(partial);
    renameSync(partial, path);
    bytes = readFileSync(path);
  } catch {
    removeIfPossible(partial);
    return { status: 'failed' };
  }
  pruneIfPossible(dir, dateIn(instant, timeZone));
  return { status: 'taken', name, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length };
}

export function takeBackup(db: Database.Database, dir: string, today: string): BackupStatus {
  const path = join(dir, backupName(today));
  const partial = `${path}.partial`;
  try {
    if (existsSync(path)) return { status: 'exists' };
    mkdirSync(dir, { recursive: true });
    rmSync(partial, { force: true });
    db.prepare('VACUUM INTO ?').run(partial);
    renameSync(partial, path);
  } catch {
    removeIfPossible(partial);
    return { status: 'failed' };
  }
  pruneIfPossible(dir, today);
  return { status: 'taken' };
}
