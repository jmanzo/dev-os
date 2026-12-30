import { copyFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { copyImportFixtures, removeTempFolders, withImportOwner } from '../../support/import-setup.ts';
import { runCli } from '../../support/run-cli.ts';

afterEach(removeTempFolders);

describe('a different manifest for an imported engagement is refused', () => {
  test('the receipt refuses a changed manifest before any write', async () => {
    const tree = copyImportFixtures();
    await withImportOwner(async (owner) => {
      const path = join(tree.manifests, 'harbor-goods-ads.json');
      expect((await runCli(['import', path, '--projects', tree.projects], owner.env)).code).toBe(0);
      const after = owner.eventCount();
      copyFileSync(join(tree.manifests, 'harbor-goods-ads.changed.json'), path);
      const run = await runCli(['import', path, '--projects', tree.projects], owner.env);
      expect(run.code).toBe(1);
      expect(run.stdout).toContain('changed_after_load');
      expect(owner.eventCount()).toBe(after);
    });
  });

  test('without the receipt, the store refuses it as key_conflict', async () => {
    const tree = copyImportFixtures();
    await withImportOwner(async (owner) => {
      const path = join(tree.manifests, 'harbor-goods-ads.json');
      expect((await runCli(['import', path, '--projects', tree.projects], owner.env)).code).toBe(0);
      const after = owner.eventCount();
      copyFileSync(join(tree.manifests, 'harbor-goods-ads.changed.json'), path);
      rmSync(join(tree.manifests, 'harbor-goods-ads.loaded.json'));
      const run = await runCli(['import', path, '--projects', tree.projects], owner.env);
      expect(run.code).toBe(5);
      expect(run.stdout + run.stderr).toContain('key_conflict');
      expect(owner.eventCount()).toBe(after);
    });
  });
});
