import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { parseManifest } from '../../../src/cli/manifest.ts';
import { hashOf, receiptFor, writeReceipt } from '../../../src/cli/receipt.ts';
import { copyImportFixtures, removeTempFolders } from '../../support/import-setup.ts';
import type { ImportTree } from '../../support/import-setup.ts';
import { runCli } from '../../support/run-cli.ts';
import type { CliRun } from '../../support/run-cli.ts';

afterEach(removeTempFolders);

const banner = 'CONGELADA 2026-12-05: la fuente es DevOS\n';
const ids = { organizations: { 'quiet-studio': 'org_1' }, contacts: { 'ivy-sample': 'con_2' } };

function walk(dir: string): string[] {
  return readdirSync(dir).sort().flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

function snapshot(root: string): Record<string, { mode: number; bytes: string }> {
  return Object.fromEntries(walk(root).map((path) => [relative(root, path), { mode: statSync(path).mode, bytes: readFileSync(path).toString('base64') }]));
}

const freeze = (tree: ImportTree, archive = tree.manifests) => runCli(['freeze', '--projects', tree.projects, '--archive', archive, '--date', '2026-12-05']);

function expectRefusedWithoutStack(run: CliRun): void {
  expect(run.code, run.stdout + run.stderr).toBe(1);
  expect(run.stdout + run.stderr).not.toMatch(/\n\s+at /);
}

describe('the freeze decides what is imported from the receipts', () => {
  test('an imported bitácora that its manifest did not register is still frozen', async () => {
    const tree = copyImportFixtures();
    const path = join(tree.manifests, 'quiet-studio.json');
    const parsed = parseManifest(readFileSync(path, 'utf8'));
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.problems));
    const manifest = { ...parsed.manifest, documents: [{ id: 'doc-1', path: 'notas.md', title: 'Notas' }] };
    writeFileSync(join(tree.projects, 'quiet-studio', 'notas.md'), 'notas\n');
    writeFileSync(path, JSON.stringify(manifest, null, 2));
    writeReceipt(tree.manifests, { folder: 'quiet-studio', receipt: receiptFor(manifest, hashOf(readFileSync(path)), ids, 'eng_3', '2026-12-05T15:00:00Z') });
    const original = readFileSync(join(tree.projects, 'quiet-studio', 'bitacora.md'), 'utf8');

    const run = await freeze(tree);
    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(run.stdout.split('\n')).toContain('quiet-studio/bitacora.md: frozen');
    expect(readFileSync(join(tree.projects, 'quiet-studio', 'bitacora.md'), 'utf8')).toBe(banner + original);
    expect(readFileSync(join(tree.projects, 'quiet-studio', 'notas.md'), 'utf8')).toBe('notas\n');
  });
});

describe('a broken DEV archive is reported in English, with exit 1, and touches nothing', () => {
  test('freeze: a receipt with no matching manifest', async () => {
    const tree = copyImportFixtures();
    writeFileSync(join(tree.manifests, 'harbor-goods.loaded.json'), JSON.stringify({ manifestSha256: 'otro', loadedAt: '2026-12-05T15:00:00Z', engagementId: 'eng_1', organizations: {}, contacts: {} }));
    const before = snapshot(tree.root);
    const run = await freeze(tree);
    expectRefusedWithoutStack(run);
    expect(run.stdout + run.stderr).toContain('there is no manifest for the receipt harbor-goods');
    expect(snapshot(tree.root)).toEqual(before);
  });

  test('freeze: a receipt that is not valid JSON', async () => {
    const tree = copyImportFixtures();
    writeFileSync(join(tree.manifests, 'harbor-goods.loaded.json'), '{');
    const before = snapshot(tree.root);
    const run = await freeze(tree);
    expectRefusedWithoutStack(run);
    expect(run.stdout + run.stderr).toContain('harbor-goods.loaded.json');
    expect(snapshot(tree.root)).toEqual(before);
  });

  test('freeze: an archive folder that does not exist', async () => {
    const tree = copyImportFixtures();
    const before = snapshot(tree.root);
    const run = await freeze(tree, join(tree.root, 'no-existe'));
    expectRefusedWithoutStack(run);
    expect(run.stdout + run.stderr).toContain('no-existe');
    expect(snapshot(tree.root)).toEqual(before);
  });

  test('import: a receipt that is not valid JSON', async () => {
    const tree = copyImportFixtures();
    writeFileSync(join(tree.manifests, 'harbor-goods.loaded.json'), '{');
    const before = snapshot(tree.root);
    const run = await runCli(['import', join(tree.manifests, 'harbor-goods-ads.json'), '--projects', tree.projects, '--check']);
    expectRefusedWithoutStack(run);
    expect(run.stdout + run.stderr).toContain('harbor-goods.loaded.json');
    expect(snapshot(tree.root)).toEqual(before);
  });
});
