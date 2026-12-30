import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { copyImportFixtures, removeTempFolders, tempFolder, withImportOwner } from '../../support/import-setup.ts';
import { runCli } from '../../support/run-cli.ts';
import type { CliRun } from '../../support/run-cli.ts';
import { expectFasterThan } from '../../support/timing.ts';

afterEach(removeTempFolders);

const valid = ['harbor-goods', 'harbor-goods-ads', 'maple-prospect', 'quiet-studio'];

async function runDrill(backup: string, env: Readonly<Record<string, string>>): Promise<CliRun> {
  const folder = tempFolder();
  const run = await runCli(['drill', backup], { ...env, TMPDIR: folder });
  expect(readdirSync(folder)).toEqual([]);
  return run;
}

describe('the restore drill', () => {
  test('a fresh backup reads the same as the live server, and a later write shows a difference', async () => {
    const tree = copyImportFixtures();
    await withImportOwner(
      async (owner) => {
        const ids: string[] = [];
        for (const name of valid) {
          expect((await runCli(['import', join(tree.manifests, `${name}.json`), '--projects', tree.projects], owner.env)).code).toBe(0);
          ids.push((JSON.parse(readFileSync(join(tree.manifests, `${name}.loaded.json`), 'utf8')) as { engagementId: string }).engagementId);
        }
        const today = ((await owner.call('standup', {})) as { today: string }).today;
        const backup = join(owner.backupDir, `devos-${today}.sqlite`);

        const started = performance.now();
        const same = await runDrill(backup, owner.env);
        expect(same.code, same.stdout + same.stderr).toBe(0);
        expectFasterThan(performance.now() - started, 10_000);
        expect(same.stdout).toContain('same');

        const brief = (await owner.call('engagement_brief', { engagementId: ids[1] })) as { version: number };
        expect((await owner.call('add_task', { engagementId: ids[1], version: brief.version, idempotencyKey: 'k-drill-1', title: 'Tarea después del respaldo' })).status).toBe('accepted');
        const differs = await runDrill(backup, owner.env);
        expect(differs.code, differs.stdout + differs.stderr).toBe(1);
        expect(differs.stdout).toContain(String(ids[1]));
      },
    );
  });

  test('without a live server it exits 4', async () => {
    const tree = copyImportFixtures();
    const backup = join(tree.root, 'devos-2026-12-05.sqlite');
    writeFileSync(backup, '');
    const run = await runDrill(backup, { DEVOS_PORT: '1', DEVOS_DATA_DIR: tmpdir(), DEVOS_BACKUP_DIR: join(tmpdir(), 'devos-test-none') });
    expect(run.code).toBe(4);
  });

  test('a missing backup exits 1 before reading the live standup, so the day keeps its first backup', async () => {
    const tree = copyImportFixtures();
    await withImportOwner(async (owner) => {
      const run = await runDrill(join(tree.root, 'devos-2026-12-05.sqlite'), owner.env);
      expect(run.code, run.stdout + run.stderr).toBe(1);
      expect(run.stdout).toContain('The backup does not exist');
      expect(existsSync(owner.backupDir) ? readdirSync(owner.backupDir) : []).toEqual([]);
    });
  });

  test('a backup that is not a database exits 1 with a message and leaves no temporary folder', async () => {
    const tree = copyImportFixtures();
    const backup = join(tree.root, 'devos-2026-12-05.sqlite');
    writeFileSync(backup, 'esto no es una base de datos');
    await withImportOwner(async (owner) => {
      const run = await runDrill(backup, owner.env);
      expect(run.code, run.stdout + run.stderr).toBe(1);
      expect(run.stdout).toContain('The backup is not usable');
      expect(run.stderr).not.toMatch(/^\s+at /m);
    });
  });

  test('drill folders of other tests that appear and disappear do not change the result', async () => {
    const tree = copyImportFixtures();
    const backup = join(tree.root, 'devos-2026-12-05.sqlite');
    writeFileSync(backup, 'esto no es una base de datos');
    await withImportOwner(async (owner) => {
      const others = [mkdtempSync(join(tmpdir(), 'devos-drill-'))];
      try {
        const running = runDrill(backup, owner.env);
        others.push(mkdtempSync(join(tmpdir(), 'devos-drill-')));
        rmSync(String(others[0]), { recursive: true });
        expect((await running).code).toBe(1);
      } finally {
        for (const dir of others) rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  test('the drill works in the temporary folder it is given', async () => {
    const tree = copyImportFixtures();
    const backup = join(tree.root, 'devos-2026-12-05.sqlite');
    writeFileSync(backup, 'esto no es una base de datos');
    const missing = join(tempFolder(), 'missing');
    await withImportOwner(async (owner) => {
      const run = await runCli(['drill', backup], { ...owner.env, TMPDIR: missing });
      expect(run.code, run.stdout + run.stderr).toBe(1);
      expect(run.stderr).toContain(missing);
    });
  });
});
