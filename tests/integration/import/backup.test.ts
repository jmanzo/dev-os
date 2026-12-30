import { chmodSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { timeZone } from '../../../src/server/config.ts';
import { operations, placeholderProcedures, runOperation } from '../../../src/server/operations.ts';
import { bogota, settableClock } from '../../support/clock.ts';
import { test as storeTest } from '../../support/crm-store.ts';
import { worstStandup } from '../../support/daily-fixtures.ts';
import { removeTempFolders, tempFolder, withImportOwner } from '../../support/import-setup.ts';

afterEach(removeTempFolders);

type Standup = { status: string; procedure?: string; alerts?: { kind: string; id?: string }[] };

describe('a backup every day the standup runs', () => {
  test('the first standup of a day takes it, and a second read leaves it as it is', async () => {
    const clock = settableClock(bogota('2026-12-07', '09:00'));
    await withImportOwner(
      async (owner) => {
        expect(existsSync(owner.backupDir)).toBe(false);
        const first = (await owner.call('standup', {})) as Standup;
        expect(first.status).toBe('ok');
        expect(first.alerts ?? []).not.toContainEqual({ kind: 'backup_failed' });
        const file = join(owner.backupDir, 'devos-2026-12-07.sqlite');
        const before = statSync(file);
        clock.set(bogota('2026-12-07', '15:00'));
        expect((await owner.call('standup', {})).status).toBe('ok');
        const after = statSync(file);
        expect([after.mtimeMs, after.size]).toEqual([before.mtimeMs, before.size]);
        expect(readdirSync(owner.backupDir)).toEqual(['devos-2026-12-07.sqlite']);
      },
      { now: clock.now },
    );
  });

  test('the day changes at midnight in America/Bogota', async () => {
    const clock = settableClock(bogota('2026-12-07', '23:59'));
    await withImportOwner(
      async (owner) => {
        await owner.call('standup', {});
        clock.set(bogota('2026-12-08', '00:01'));
        await owner.call('standup', {});
        expect(readdirSync(owner.backupDir).sort()).toEqual(['devos-2026-12-07.sqlite', 'devos-2026-12-08.sqlite']);
      },
      { now: clock.now },
    );
  });

  test('backups dated more than 30 days before today are removed (FR-020)', async () => {
    const clock = settableClock(bogota('2026-12-07', '09:00'));
    const backupDir = join(tempFolder(), 'backups');
    mkdirSync(backupDir);
    for (const name of ['devos-2026-11-06.sqlite', 'devos-2026-11-07.sqlite', 'devos-2026-11-08.sqlite', 'devos-2026-12-06.sqlite', 'notes.txt']) writeFileSync(join(backupDir, name), '');
    await withImportOwner(
      async (owner) => {
        await owner.call('standup', {});
        expect(readdirSync(backupDir).sort()).toEqual(['devos-2026-11-07.sqlite', 'devos-2026-11-08.sqlite', 'devos-2026-12-06.sqlite', 'devos-2026-12-07.sqlite', 'notes.txt']);
      },
      { now: clock.now, backupDir },
    );
  });

  test('a folder that cannot be written gives backup_failed, and the next read that day tries again', async () => {
    const clock = settableClock(bogota('2026-12-07', '09:00'));
    const backupDir = join(tempFolder(), 'backups');
    mkdirSync(backupDir);
    chmodSync(backupDir, 0o500);
    try {
      await withImportOwner(
        async (owner) => {
          const failed = (await owner.call('standup', {})) as Standup;
          expect(failed.status).toBe('ok');
          expect(failed.procedure?.length).toBeGreaterThan(0);
          expect(failed.alerts).toContainEqual({ kind: 'backup_failed' });
          expect(readdirSync(backupDir)).toEqual([]);
          chmodSync(backupDir, 0o700);
          clock.set(bogota('2026-12-07', '10:00'));
          const retried = (await owner.call('standup', {})) as Standup;
          expect(retried.alerts ?? []).not.toContainEqual({ kind: 'backup_failed' });
          expect(readdirSync(backupDir)).toEqual(['devos-2026-12-07.sqlite']);
        },
        { now: clock.now, backupDir },
      );
    } finally {
      chmodSync(backupDir, 0o700);
    }
  });
});

describe('the standup read stays within its budget with backup_failed (non-negotiable)', () => {
  storeTest('the worst case with an unwritable backup folder is within 30,000 code points and has the alert', ({ dailyStore }) => {
    worstStandup(dailyStore);
    const blocked = join(tempFolder(), 'backups');
    writeFileSync(blocked, 'a file sits here');
    const result = runOperation(
      { core: { store: dailyStore.store, db: dailyStore.db, now: dailyStore.clock.now, timeZone, procedures: placeholderProcedures, backupDir: blocked }, operations, logRejection: dailyStore.logRejection },
      'standup',
      {},
    ) as unknown as Standup;
    expect(Array.from(JSON.stringify(result)).length).toBeLessThanOrEqual(30_000);
    expect(result.alerts).toContainEqual({ kind: 'backup_failed' });
    removeTempFolders();
  });
});
