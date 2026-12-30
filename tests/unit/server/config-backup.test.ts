import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { ConfigError, pullMarker, readConfig, readPullDir } from '../../../src/server/config.ts';

const folders: string[] = [];

function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'devos-unit-'));
  folders.push(dir);
  return dir;
}

function reasonOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    if (error instanceof ConfigError) return error.reason;
    throw error;
  }
  throw new Error('expected a ConfigError');
}

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('the backup folder setting', () => {
  test('defaults to <HOME>/DevOS-backups', () => {
    const home = folder();
    expect(readConfig({ DEVOS_DATA_DIR: folder(), HOME: home }, folder()).backupDir).toBe(join(home, 'DevOS-backups'));
  });

  test('DEVOS_BACKUP_DIR overrides it', () => {
    const backupDir = folder();
    expect(readConfig({ DEVOS_DATA_DIR: folder(), DEVOS_BACKUP_DIR: backupDir, HOME: folder() }, folder()).backupDir).toBe(backupDir);
  });

  test('a folder under a synced folder is refused', () => {
    const home = folder();
    const backupDir = join(home, 'Library', 'Mobile Documents', 'x');
    expect(reasonOf(() => readConfig({ DEVOS_DATA_DIR: folder(), DEVOS_BACKUP_DIR: backupDir, HOME: home }, folder()))).toBe('synced_backup_dir');
  });

  test('a folder inside a git working tree is refused', () => {
    const repo = folder();
    mkdirSync(join(repo, '.git'));
    const backupDir = join(repo, 'backups');
    expect(reasonOf(() => readConfig({ DEVOS_DATA_DIR: folder(), DEVOS_BACKUP_DIR: backupDir, HOME: folder() }, folder()))).toBe('versioned_backup_dir');
  });

  test('a folder that does not exist yet is accepted', () => {
    const backupDir = join(folder(), 'not', 'yet');
    expect(readConfig({ DEVOS_DATA_DIR: folder(), DEVOS_BACKUP_DIR: backupDir, HOME: folder() }, folder()).backupDir).toBe(backupDir);
  });

  test('once pull-backup has marked <HOME>/DevOS-backups, the default is <HOME>/DevOS-dev-backups', () => {
    const home = folder();
    mkdirSync(join(home, 'DevOS-backups'));
    writeFileSync(join(home, 'DevOS-backups', pullMarker), '');
    expect(readConfig({ DEVOS_DATA_DIR: folder(), HOME: home }, folder()).backupDir).toBe(join(home, 'DevOS-dev-backups'));
  });

  test('DEVOS_BACKUP_DIR naming a folder marked by pull-backup is refused', () => {
    const home = folder();
    const pulled = join(home, 'DevOS-backups');
    mkdirSync(pulled);
    writeFileSync(join(pulled, pullMarker), '');
    expect(reasonOf(() => readConfig({ DEVOS_DATA_DIR: folder(), DEVOS_BACKUP_DIR: pulled, HOME: home }, folder()))).toBe('pulled_backup_dir');
  });
});

describe('the pull folder setting', () => {
  test('stays <HOME>/DevOS-backups when it is marked', () => {
    const home = folder();
    mkdirSync(join(home, 'DevOS-backups'));
    writeFileSync(join(home, 'DevOS-backups', pullMarker), '');
    expect(readPullDir({}, home)).toBe(join(home, 'DevOS-backups'));
  });

  test('DEVOS_BACKUP_DIR overrides it, with the synced refusal', () => {
    const home = folder();
    const dir = folder();
    expect(readPullDir({ DEVOS_BACKUP_DIR: dir }, home)).toBe(dir);
    expect(reasonOf(() => readPullDir({ DEVOS_BACKUP_DIR: join(home, 'Dropbox', 'x') }, home))).toBe('synced_backup_dir');
  });
});
