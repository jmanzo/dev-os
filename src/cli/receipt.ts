import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isNewValue } from './manifest.ts';
import type { Ids, Manifest, ManifestChannel } from './manifest.ts';

export type ReceiptChannel = { name: string; value: string; accessHint?: string; confirmNew?: true };
export type ReceiptContact = { id: string; organization: string; name: string; channels: ReceiptChannel[] };
export type Receipt = {
  manifestSha256: string;
  loadedAt: string;
  engagementId: string;
  organizations: Record<string, { id: string; name: string }>;
  contacts: Record<string, ReceiptContact>;
};
export type FolderReceipt = { folder: string; receipt: Receipt };

export type Difference = { kind: 'organization' | 'contact'; slug: string; fact: 'name' | 'organization' | 'channels'; folder: string };
export type Comparison =
  | { status: 'new' }
  | { status: 'already_loaded'; receipt: Receipt }
  | { status: 'changed_after_load'; receipt: Receipt }
  | { status: 'shared_facts_differ'; differences: Difference[] };

const suffix = '.loaded.json';

export class ArchiveError extends Error {}

export function hashOf(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function receiptPath(dir: string, folder: string): string {
  return join(dir, `${folder}${suffix}`);
}

export function readReceipts(dir: string): FolderReceipt[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(suffix))
    .sort()
    .map((name) => {
      try {
        return { folder: name.slice(0, -suffix.length), receipt: JSON.parse(readFileSync(join(dir, name), 'utf8')) as Receipt };
      } catch {
        throw new ArchiveError(`the receipt ${join(dir, name)} is not valid JSON`);
      }
    });
}

export function writeReceipt(dir: string, entry: FolderReceipt): void {
  const path = receiptPath(dir, entry.folder);
  writeFileSync(`${path}.partial`, `${JSON.stringify(entry.receipt, null, 2)}\n`);
  renameSync(`${path}.partial`, path);
}

function channelFacts(manifest: Manifest, channels: readonly ManifestChannel[]): ReceiptChannel[] {
  return channels.map((channel) => ({
    name: channel.name,
    value: channel.value,
    ...(channel.accessHint === undefined ? {} : { accessHint: channel.accessHint }),
    ...(isNewValue(manifest, 'channelNames', channel.name) ? { confirmNew: true as const } : {}),
  }));
}

export function receiptFor(manifest: Manifest, hash: string, ids: Ids, engagementId: string, loadedAt: string): Receipt {
  const idOf = (map: Readonly<Record<string, string>>, slug: string): string => map[slug] ?? '';
  return {
    manifestSha256: hash,
    loadedAt,
    engagementId,
    organizations: Object.fromEntries(manifest.organizations.map((organization) => [organization.slug, { id: idOf(ids.organizations, organization.slug), name: organization.name }])),
    contacts: Object.fromEntries(
      manifest.contacts.map((contact) => [contact.slug, { id: idOf(ids.contacts, contact.slug), organization: contact.organization, name: contact.name, channels: channelFacts(manifest, contact.channels) }]),
    ),
  };
}

export function compareWithReceipts(manifest: Manifest, hash: string, receipts: readonly FolderReceipt[]): Comparison {
  const own = receipts.find((entry) => entry.folder === manifest.folder);
  if (own) return own.receipt.manifestSha256 === hash ? { status: 'already_loaded', receipt: own.receipt } : { status: 'changed_after_load', receipt: own.receipt };
  const differences: Difference[] = [];
  for (const { folder, receipt } of receipts) {
    for (const organization of manifest.organizations) {
      const earlier = receipt.organizations[organization.slug];
      if (earlier && earlier.name !== organization.name) differences.push({ kind: 'organization', slug: organization.slug, fact: 'name', folder });
    }
    for (const contact of manifest.contacts) {
      const earlier = receipt.contacts[contact.slug];
      if (!earlier) continue;
      if (earlier.name !== contact.name) differences.push({ kind: 'contact', slug: contact.slug, fact: 'name', folder });
      if (earlier.organization !== contact.organization) differences.push({ kind: 'contact', slug: contact.slug, fact: 'organization', folder });
      if (JSON.stringify(earlier.channels) !== JSON.stringify(channelFacts(manifest, contact.channels))) differences.push({ kind: 'contact', slug: contact.slug, fact: 'channels', folder });
    }
  }
  return differences.length > 0 ? { status: 'shared_facts_differ', differences } : { status: 'new' };
}
