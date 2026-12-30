import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, test } from 'vitest';
import { backupName, backupsToRemove, latestBackup, oldestBackupDate, onDemandName, takeBackup, takeBackupNow } from '../../../src/core/daily/backup.ts';

const folders: string[] = [];
const open: Database.Database[] = [];

function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'devos-unit-'));
  folders.push(dir);
  return dir;
}

function database(): Database.Database {
  const db = new Database(join(folder(), 'devos.sqlite'));
  open.push(db);
  db.pragma('journal_mode = WAL');
  db.exec('CREATE TABLE event (sequence INTEGER PRIMARY KEY, data TEXT NOT NULL)');
  const insert = db.prepare('INSERT INTO event (data) VALUES (?)');
  for (let index = 0; index < 20; index += 1) insert.run(`row ${String(index)}`);
  return db;
}

afterEach(() => {
  for (const db of open.splice(0)) db.close();
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('the backup', () => {
  test('is named with its date', () => {
    expect(backupName('2026-12-07')).toBe('devos-2026-12-07.sqlite');
  });

  test('removes only backups older than 30 days, keeps the one exactly 30 days old, and never touches other files (FR-020)', () => {
    const names = ['devos-2026-11-06.sqlite', 'devos-2026-11-07.sqlite', 'devos-2026-11-08.sqlite', 'devos-2026-12-06.sqlite', 'notes.txt'];
    expect(backupsToRemove(names, '2026-12-07')).toEqual(['devos-2026-11-06.sqlite']);
  });

  test('writes a complete copy through a .partial file', () => {
    const db = database();
    const dir = join(folder(), 'backups');
    expect(takeBackup(db, dir, '2026-12-07')).toEqual({ status: 'taken' });
    expect(readdirSync(dir)).toEqual(['devos-2026-12-07.sqlite']);
    const copy = new Database(join(dir, 'devos-2026-12-07.sqlite'), { readonly: true });
    open.push(copy);
    expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(copy.prepare('SELECT * FROM event ORDER BY sequence').all()).toEqual(db.prepare('SELECT * FROM event ORDER BY sequence').all());
  });

  test('prunes old backups after a new one', () => {
    const db = database();
    const dir = folder();
    for (const name of ['devos-2026-11-06.sqlite', 'devos-2026-11-08.sqlite', 'notes.txt']) writeFileSync(join(dir, name), '');
    expect(takeBackup(db, dir, '2026-12-07').status).toBe('taken');
    expect(readdirSync(dir).sort()).toEqual(['devos-2026-11-08.sqlite', 'devos-2026-12-07.sqlite', 'notes.txt']);
  });

  test('does nothing when today has its file', () => {
    const db = database();
    const dir = folder();
    writeFileSync(join(dir, 'devos-2026-12-07.sqlite'), 'earlier');
    expect(takeBackup(db, dir, '2026-12-07')).toEqual({ status: 'exists' });
  });

  test('fails, leaving no file for today, when the folder cannot be created', () => {
    const db = database();
    const blocked = join(folder(), 'backups');
    writeFileSync(blocked, 'a file sits here');
    expect(takeBackup(db, blocked, '2026-12-07')).toEqual({ status: 'failed' });
    expect(existsSync(join(blocked, 'devos-2026-12-07.sqlite'))).toBe(false);
  });
});

describe('on-demand backups and the latest one (R8)', () => {
  test('onDemandName adds the Bogotá time', () => {
    expect(onDemandName(new Date('2026-12-09T15:15:00.000Z'), 'America/Bogota')).toBe('devos-2026-12-09T101500.sqlite');
  });

  test('latestBackup picks the greatest date and time, counts a daily name as T000000, and ignores .partial', () => {
    expect(latestBackup(['devos-2026-12-08.sqlite', 'devos-2026-12-09.sqlite', 'devos-2026-12-08T235959.sqlite'])).toBe('devos-2026-12-09.sqlite');
    expect(latestBackup(['devos-2026-12-09.sqlite', 'devos-2026-12-09T000001.sqlite'])).toBe('devos-2026-12-09T000001.sqlite');
    expect(latestBackup(['devos-2026-12-09.sqlite', 'devos-2026-12-10T101500.sqlite.partial', 'notes.txt'])).toBe('devos-2026-12-09.sqlite');
    expect(latestBackup(['notes.txt'])).toBeNull();
  });

  test('oldestBackupDate gives the date of the oldest backup of either kind', () => {
    expect(oldestBackupDate(['devos-2026-12-09.sqlite', 'devos-2026-12-07T101500.sqlite', 'devos-2026-12-01.sqlite.partial'])).toBe('2026-12-07');
    expect(oldestBackupDate([])).toBeNull();
  });

  test('backupsToRemove prunes both patterns after 30 days', () => {
    const names = ['devos-2026-11-06.sqlite', 'devos-2026-11-06T120000.sqlite', 'devos-2026-11-07T120000.sqlite', 'devos-2026-12-06T080000.sqlite'];
    expect(backupsToRemove(names, '2026-12-07')).toEqual(['devos-2026-11-06.sqlite', 'devos-2026-11-06T120000.sqlite']);
  });

  test('takeBackupNow writes through .partial and returns name, SHA-256 and size', () => {
    const db = database();
    const dir = join(folder(), 'backups');
    const taken = takeBackupNow(db, dir, new Date('2026-12-09T15:15:00.000Z'), 'America/Bogota');
    expect(taken).toMatchObject({ status: 'taken', name: 'devos-2026-12-09T101500.sqlite' });
    if (taken.status !== 'taken') throw new Error('not taken');
    const bytes = readFileSync(join(dir, taken.name));
    expect(taken.bytes).toBe(bytes.length);
    expect(taken.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    expect(readdirSync(dir)).toEqual([taken.name]);
  });

  test('takeBackupNow fails cleanly when the folder cannot be written', () => {
    const db = database();
    const file = join(folder(), 'a-file');
    writeFileSync(file, 'x');
    expect(takeBackupNow(db, join(file, 'backups'), new Date(), 'America/Bogota')).toEqual({ status: 'failed' });
  });
});
