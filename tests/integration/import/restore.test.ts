import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { bogota } from '../../support/clock.ts';
import { copyImportFixtures, removeTempFolders, startImportOwner, tempFolder } from '../../support/import-setup.ts';
import type { StartedOwner } from '../../support/import-setup.ts';
import { runCli } from '../../support/run-cli.ts';

afterEach(removeTempFolders);

const valid = ['harbor-goods', 'harbor-goods-ads', 'maple-prospect', 'quiet-studio'];
const instant = bogota('2026-12-07', '09:00');
const now = () => new Date(instant);

async function loaded(): Promise<{ owner: StartedOwner; dataDir: string; backupDir: string; ids: string[] }> {
  const dataDir = tempFolder();
  const backupDir = join(tempFolder(), 'backups');
  const tree = copyImportFixtures();
  const owner = await startImportOwner({ dataDir, backupDir, now });
  const ids: string[] = [];
  for (const name of valid) {
    const run = await runCli(['import', join(tree.manifests, `${name}.json`), '--projects', tree.projects], owner.env);
    expect(run.code, run.stdout + run.stderr).toBe(0);
    ids.push((JSON.parse(readFileSync(join(tree.manifests, `${name}.loaded.json`), 'utf8')) as { engagementId: string }).engagementId);
  }
  return { owner, dataDir, backupDir, ids };
}

async function reads(owner: StartedOwner, ids: readonly string[]): Promise<unknown[]> {
  const results: unknown[] = [await owner.call('standup', {})];
  for (const engagementId of ids) results.push(await owner.call('engagement_brief', { engagementId }));
  return results;
}

describe('a restore from backup gives the same reads (non-negotiable)', () => {
  test('stop, restore, restart: the same standup and briefs, without the write made after the backup', async () => {
    const { owner, dataDir, backupDir, ids } = await loaded();
    const before = await reads(owner, ids);
    const backup = join(backupDir, 'devos-2026-12-07.sqlite');
    expect(existsSync(backup)).toBe(true);
    const brief = (await owner.call('engagement_brief', { engagementId: ids[0] })) as { version: number };
    const added = await owner.call('add_task', { engagementId: ids[0], version: brief.version, idempotencyKey: 'k-restore-1', title: 'Tarea después del respaldo' });
    expect(added.status).toBe('accepted');
    await owner.stop();
    const present = readdirSync(dataDir).filter((name) => name.startsWith('devos.sqlite'));

    const run = await runCli(['restore', backup], owner.env);
    expect(run.code, run.stdout + run.stderr).toBe(0);
    const kept = readdirSync(dataDir).filter((name) => name.startsWith('devos.sqlite.before-restore-'));
    const stamp = /^devos\.sqlite\.before-restore-(\d{8}T\d{6}Z)$/.exec(kept.find((name) => /Z$/.test(name)) ?? '')?.[1];
    expect(stamp, kept.join(', ')).toBeDefined();
    for (const name of present) {
      const suffix = name.slice('devos.sqlite'.length);
      expect(kept, name).toContain(`devos.sqlite.before-restore-${String(stamp)}${suffix}`);
    }
    expect(run.stdout).toContain(`devos.sqlite.before-restore-${String(stamp)}`);

    const restarted = await startImportOwner({ dataDir, backupDir, now });
    try {
      const after = await reads(restarted, ids);
      expect(after).toEqual(before);
      expect(JSON.stringify(after)).not.toContain('Tarea después del respaldo');
    } finally {
      await restarted.stop();
    }
  });

  test('restore is refused while a server owns the database, and changes nothing', async () => {
    const { owner, dataDir, backupDir } = await loaded();
    try {
      await owner.call('standup', {});
      const listing = readdirSync(dataDir).sort();
      const run = await runCli(['restore', join(backupDir, 'devos-2026-12-07.sqlite')], owner.env);
      expect(run.code).toBe(3);
      expect(readdirSync(dataDir).sort()).toEqual(listing);
    } finally {
      await owner.stop();
    }
  });

  test('a backup that fails its integrity check is refused, and nothing changes', async () => {
    const { owner, dataDir, backupDir } = await loaded();
    await owner.call('standup', {});
    await owner.stop();
    const backup = join(backupDir, 'devos-2026-12-07.sqlite');
    const bytes = readFileSync(backup);
    const truncated = join(backupDir, 'devos-truncated.sqlite');
    writeFileSync(truncated, bytes.subarray(0, Math.floor(bytes.length / 2)));
    const listing = readdirSync(dataDir).sort();
    const live = readFileSync(join(dataDir, 'devos.sqlite'));
    const run = await runCli(['restore', truncated], owner.env);
    expect(run.code, run.stdout + run.stderr).toBe(1);
    expect(readdirSync(dataDir).sort()).toEqual(listing);
    expect(readFileSync(join(dataDir, 'devos.sqlite')).equals(live)).toBe(true);
  });
});
