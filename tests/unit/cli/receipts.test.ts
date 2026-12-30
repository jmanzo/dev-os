import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { parseManifest } from '../../../src/cli/manifest.ts';
import type { Manifest } from '../../../src/cli/manifest.ts';
import { compareWithReceipts, hashOf, readReceipts, receiptFor, writeReceipt } from '../../../src/cli/receipt.ts';
import type { FolderReceipt } from '../../../src/cli/receipt.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const manifests = join(root, 'fixtures', 'import_manifest', 'manifests');
const folders: string[] = [];

function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'devos-unit-'));
  folders.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fixture(name: string): { manifest: Manifest; hash: string } {
  const bytes = readFileSync(join(manifests, `${name}.json`));
  const parsed = parseManifest(bytes.toString('utf8'));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.problems));
  return { manifest: parsed.manifest, hash: hashOf(bytes) };
}

const ids = { organizations: { 'harbor-goods': 'org_1', 'sample-studio': 'org_2' }, contacts: { 'rita-sample': 'con_3', 'bea-sample': 'con_4' } };

function receiptOf(name: string): FolderReceipt {
  const { manifest, hash } = fixture(name);
  return { folder: manifest.folder, receipt: receiptFor(manifest, hash, ids, 'eng_9', '2026-12-05T15:00:00Z') };
}

describe('receipts', () => {
  test('the hash is the SHA-256 of the bytes', () => {
    expect(hashOf(Buffer.from('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  test('a receipt holds the fields of data-model §2', () => {
    const { receipt } = receiptOf('harbor-goods-ads');
    expect(receipt).toEqual({
      manifestSha256: fixture('harbor-goods-ads').hash,
      loadedAt: '2026-12-05T15:00:00Z',
      engagementId: 'eng_9',
      organizations: { 'harbor-goods': { id: 'org_1', name: 'Harbor Goods Example Co' }, 'sample-studio': { id: 'org_2', name: 'Sample Studio Example' } },
      contacts: {
        'rita-sample': { id: 'con_3', organization: 'harbor-goods', name: 'Rita Example', channels: [{ name: 'Gmail', value: 'rita@example.com' }] },
        'bea-sample': { id: 'con_4', organization: 'sample-studio', name: 'Bea Example', channels: [] },
      },
    });
  });

  test('written through a .partial file, then read back by folder; other files are ignored', () => {
    const dir = folder();
    writeReceipt(dir, receiptOf('harbor-goods-ads'));
    writeFileSync(join(dir, 'harbor-goods.json'), '{}');
    expect(readdirSync(dir).sort()).toEqual(['harbor-goods-ads.loaded.json', 'harbor-goods.json']);
    expect(readReceipts(dir)).toEqual([receiptOf('harbor-goods-ads')]);
  });

  test('same folder and same hash is already_loaded', () => {
    const { manifest, hash } = fixture('harbor-goods-ads');
    expect(compareWithReceipts(manifest, hash, [receiptOf('harbor-goods-ads')]).status).toBe('already_loaded');
  });

  test('same folder and another hash is changed_after_load', () => {
    const { manifest, hash } = fixture('harbor-goods-ads.changed');
    expect(compareWithReceipts(manifest, hash, [receiptOf('harbor-goods-ads')]).status).toBe('changed_after_load');
  });

  test('a shared slug with other facts in another receipt is shared_facts_differ, listing each fact', () => {
    const { manifest, hash } = fixture('harbor-goods-ads.bad-shared');
    const other = structuredClone(receiptOf('harbor-goods'));
    other.folder = 'harbor-goods';
    const rita = other.receipt.contacts['rita-sample'];
    if (rita) {
      rita.organization = 'sample-studio';
      rita.channels = [{ name: 'Gmail', value: 'rita@example.org' }];
    }
    const result = compareWithReceipts(manifest, hash, [other]);
    expect(result).toEqual({
      status: 'shared_facts_differ',
      differences: [
        { kind: 'contact', slug: 'rita-sample', fact: 'name', folder: 'harbor-goods' },
        { kind: 'contact', slug: 'rita-sample', fact: 'organization', folder: 'harbor-goods' },
        { kind: 'contact', slug: 'rita-sample', fact: 'channels', folder: 'harbor-goods' },
      ],
    });
  });

  test('a shared contact whose channel is confirmed new in only one manifest is shared_facts_differ on channels', () => {
    const { manifest, hash } = fixture('harbor-goods-ads');
    const confirmed: Manifest = { ...structuredClone(manifest), newValues: { channelNames: ['Gmail'] } };
    const other = structuredClone(receiptOf('harbor-goods'));
    other.folder = 'harbor-goods';
    expect(compareWithReceipts(confirmed, hash, [other])).toEqual({
      status: 'shared_facts_differ',
      differences: [{ kind: 'contact', slug: 'rita-sample', fact: 'channels', folder: 'harbor-goods' }],
    });
    const loaded = structuredClone(other);
    loaded.receipt = receiptFor(confirmed, 'h', ids, 'eng_9', '2026-12-05T15:00:00Z');
    expect(loaded.receipt.contacts['rita-sample']?.channels).toEqual([{ name: 'Gmail', value: 'rita@example.com', confirmNew: true }]);
    expect(compareWithReceipts(manifest, hash, [loaded]).status).toBe('shared_facts_differ');
  });

  test('an organization whose name differs is shared_facts_differ', () => {
    const { manifest, hash } = fixture('harbor-goods-ads');
    const other = structuredClone(receiptOf('harbor-goods'));
    const organization = other.receipt.organizations['harbor-goods'];
    if (organization) organization.name = 'Harbor Goods Other Example';
    expect(compareWithReceipts(manifest, hash, [other])).toMatchObject({ status: 'shared_facts_differ', differences: [{ kind: 'organization', slug: 'harbor-goods', fact: 'name' }] });
  });

  test('otherwise it is new', () => {
    const { manifest, hash } = fixture('harbor-goods-ads');
    expect(compareWithReceipts(manifest, hash, []).status).toBe('new');
    expect(compareWithReceipts(fixture('maple-prospect').manifest, fixture('maple-prospect').hash, [receiptOf('harbor-goods-ads')]).status).toBe('new');
  });
});
