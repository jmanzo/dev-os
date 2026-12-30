import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { copyImportFixtures, removeTempFolders, withImportOwner } from '../../support/import-setup.ts';
import { runCli } from '../../support/run-cli.ts';

afterEach(removeTempFolders);

type Receipt = { engagementId: string; organizations: Record<string, { id: string }>; contacts: Record<string, { id: string }> };

function receipt(dir: string, folder: string): Receipt {
  return JSON.parse(readFileSync(join(dir, `${folder}.loaded.json`), 'utf8')) as Receipt;
}

describe('two engagements share an organization and its people', () => {
  test.each([
    ['harbor-goods', 'harbor-goods-ads'],
    ['harbor-goods-ads', 'harbor-goods'],
  ])('loading %s then %s gives one organization and one contact, linked to both', async (first, second) => {
    const tree = copyImportFixtures();
    await withImportOwner(async (owner) => {
      for (const name of [first, second]) {
        const run = await runCli(['import', join(tree.manifests, `${name}.json`), '--projects', tree.projects], owner.env);
        expect(run.code, run.stdout + run.stderr).toBe(0);
      }
      const shop = receipt(tree.manifests, 'harbor-goods');
      const ads = receipt(tree.manifests, 'harbor-goods-ads');
      expect(shop.organizations['harbor-goods']).toEqual(ads.organizations['harbor-goods']);
      expect(shop.contacts['rita-sample']).toEqual(ads.contacts['rita-sample']);

      const organizationId = shop.organizations['harbor-goods']?.id;
      const organization = (await owner.call('read_subject', { subject: { kind: 'organization', id: organizationId } })) as { state: { engagements: { engagementId: string }[] } };
      expect(organization.state.engagements.map((engagement) => engagement.engagementId).sort()).toEqual([shop.engagementId, ads.engagementId].sort());

      const contact = (await owner.call('read_subject', { subject: { kind: 'contact', id: shop.contacts['rita-sample']?.id } })) as { state: { engagements: { engagementId: string; engagementRole: string }[] } };
      expect(contact.state.engagements.map((engagement) => [engagement.engagementId, engagement.engagementRole]).sort()).toEqual(
        [[shop.engagementId, 'client'], [ads.engagementId, 'client']].sort(),
      );

      const created = owner.doors.owner.database
        .prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM event WHERE event_type = 'organization_created' AND json_extract(data, '$.name') = 'Harbor Goods Example Co'")
        .get();
      expect(created?.count).toBe(1);
    });
  });

  test('a shared contact whose channel is confirmed new in only one manifest is refused before any write', async () => {
    const tree = copyImportFixtures();
    const path = join(tree.manifests, 'harbor-goods-ads.json');
    const manifest = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
    writeFileSync(path, JSON.stringify({ ...manifest, newValues: { channelNames: ['Gmail'] } }));
    await withImportOwner(async (owner) => {
      expect((await runCli(['import', join(tree.manifests, 'harbor-goods.json'), '--projects', tree.projects], owner.env)).code).toBe(0);
      const after = owner.eventCount();
      const run = await runCli(['import', path, '--projects', tree.projects], owner.env);
      expect(run.code, run.stdout + run.stderr).toBe(1);
      expect(run.stdout).toContain('contacts[rita-sample].channels: shared_facts_differ');
      expect(owner.eventCount()).toBe(after);
    });
  });

  test('a manifest whose shared contact differs is refused before any write', async () => {
    const tree = copyImportFixtures();
    await withImportOwner(async (owner) => {
      expect((await runCli(['import', join(tree.manifests, 'harbor-goods.json'), '--projects', tree.projects], owner.env)).code).toBe(0);
      const after = owner.eventCount();
      const run = await runCli(['import', join(tree.manifests, 'harbor-goods-ads.bad-shared.json'), '--projects', tree.projects], owner.env);
      expect(run.code).toBe(1);
      expect(run.stdout).toContain('contacts[rita-sample].name: shared_facts_differ');
      expect(owner.eventCount()).toBe(after);
    });
  });
});
