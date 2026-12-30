import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { hashOf } from '../../../src/cli/receipt.ts';
import { copyImportFixtures, expectBriefMatches, readManifest, removeTempFolders, withImportOwner } from '../../support/import-setup.ts';
import { runCli } from '../../support/run-cli.ts';
import { timingOff } from '../../support/timing.ts';

afterEach(removeTempFolders);

const valid = ['harbor-goods', 'harbor-goods-ads', 'maple-prospect', 'quiet-studio'];

describe('each manifest agrees with its engagement_brief', () => {
  test('every valid fixture loads, its brief matches it, and it leaves a receipt', async () => {
    const tree = copyImportFixtures();
    await withImportOwner(async (owner) => {
      for (const name of valid) {
        const path = join(tree.manifests, `${name}.json`);
        const run = await runCli(['import', path, '--projects', tree.projects], owner.env);
        expect(run.code, run.stdout + run.stderr).toBe(0);
        const engagementId = /\beng_\d+\b/.exec(run.stdout)?.[0];
        expect(engagementId, run.stdout).toBeDefined();
        const brief = await owner.call('engagement_brief', { engagementId });
        expect(brief.status).toBe('ok');
        expectBriefMatches(readManifest(path), brief);

        const receiptPath = join(tree.manifests, `${name}.loaded.json`);
        expect(existsSync(receiptPath)).toBe(true);
        const receipt = JSON.parse(readFileSync(receiptPath, 'utf8')) as Record<string, unknown>;
        expect(Object.keys(receipt).sort()).toEqual(['contacts', 'engagementId', 'loadedAt', 'manifestSha256', 'organizations']);
        expect(receipt.engagementId).toBe(engagementId);
        expect(receipt.manifestSha256).toBe(hashOf(readFileSync(path)));
      }
    });
  });

  test.skipIf(timingOff)('one import of the largest fixture finishes under 2 seconds', async () => {
    const tree = copyImportFixtures();
    await withImportOwner(async (owner) => {
      const started = performance.now();
      const run = await runCli(['import', join(tree.manifests, 'harbor-goods.json'), '--projects', tree.projects], owner.env);
      expect(run.code).toBe(0);
      expect(performance.now() - started).toBeLessThan(2000);
    });
  });
});
