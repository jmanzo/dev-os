import { readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { contactWrites, organizationWrites } from '../../../src/cli/manifest.ts';
import { copyImportFixtures, readManifest, removeTempFolders, withImportOwner } from '../../support/import-setup.ts';
import type { ImportOwner } from '../../support/import-setup.ts';
import { runCli } from '../../support/run-cli.ts';

afterEach(removeTempFolders);

function bySlugs(value: unknown, ids: Readonly<Record<string, string>>): unknown {
  let text = JSON.stringify(value);
  for (const [slug, id] of Object.entries(ids)) text = text.split(`"${id}"`).join(`"${slug}"`);
  return JSON.parse(text.replace(/"(chn|lnk|tsk|nte|doc)_\d+"/g, '"$1"').replace(/"sequence":\d+/g, '"sequence":0').replace(/"version":\d+/g, '"version":0'));
}

async function loadedState(owner: ImportOwner, receiptPath: string): Promise<{ events: number; brief: unknown }> {
  const receipt = JSON.parse(readFileSync(receiptPath, 'utf8')) as { engagementId: string; organizations: Record<string, { id: string }>; contacts: Record<string, { id: string }> };
  const brief = await owner.call('engagement_brief', { engagementId: receipt.engagementId });
  const ids: Record<string, string> = { engagement: receipt.engagementId };
  for (const [slug, entry] of [...Object.entries(receipt.organizations), ...Object.entries(receipt.contacts)]) ids[slug] = entry.id;
  return { events: owner.eventCount(), brief: bySlugs(brief, ids) };
}

describe('loading the same manifest twice is idempotent (non-negotiable)', () => {
  test('a second load stores nothing and says so', async () => {
    const tree = copyImportFixtures();
    await withImportOwner(async (owner) => {
      const path = join(tree.manifests, 'harbor-goods.json');
      expect((await runCli(['import', path, '--projects', tree.projects], owner.env)).code).toBe(0);
      const after = owner.eventCount();
      const again = await runCli(['import', path, '--projects', tree.projects], owner.env);
      expect(again.code).toBe(0);
      expect(again.stdout).toContain('already imported; nothing new');
      expect(owner.eventCount()).toBe(after);
    });
  });

  test('a second load through a link to the projects folder stores nothing', async () => {
    const tree = copyImportFixtures();
    await withImportOwner(async (owner) => {
      const path = join(tree.manifests, 'harbor-goods.json');
      expect((await runCli(['import', path, '--projects', tree.projects], owner.env)).code).toBe(0);
      const after = owner.eventCount();
      const link = join(tree.root, 'proyectos');
      symlinkSync(tree.projects, link);
      const again = await runCli(['import', path, '--projects', link], owner.env);
      expect(again.code, again.stdout).toBe(0);
      expect(again.stdout).toContain('already imported; nothing new');
      expect(owner.eventCount()).toBe(after);
    });
  });

  test('an interrupted load is completed, and ends as an uninterrupted one', async () => {
    const tree = copyImportFixtures();
    const path = join(tree.manifests, 'harbor-goods.json');
    const receipt = join(tree.manifests, 'harbor-goods.loaded.json');
    const whole = await withImportOwner(async (owner) => {
      expect((await runCli(['import', path, '--projects', tree.projects], owner.env)).code).toBe(0);
      return loadedState(owner, receipt);
    });
    const { rmSync } = await import('node:fs');
    rmSync(receipt);
    const resumed = await withImportOwner(async (owner) => {
      const manifest = readManifest(path);
      const organizations: Record<string, string> = {};
      for (const { slug, write } of organizationWrites(manifest)) {
        const result = await owner.call('append_events', write);
        expect(result.status).toBe('accepted');
        organizations[slug] = String((result as { events: { subject: { id: string } }[] }).events[0]?.subject.id);
      }
      for (const { write } of contactWrites(manifest, organizations)) expect((await owner.call('append_events', write)).status).toBe('accepted');
      const run = await runCli(['import', path, '--projects', tree.projects], owner.env);
      expect(run.code, run.stdout + run.stderr).toBe(0);
      return loadedState(owner, receipt);
    });
    expect(resumed).toEqual(whole);
  });
});
