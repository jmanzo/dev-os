import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { copyImportFixtures, removeTempFolders, withImportOwner } from '../../support/import-setup.ts';
import type { ImportTree } from '../../support/import-setup.ts';
import { runCli } from '../../support/run-cli.ts';

afterEach(removeTempFolders);

const valid = ['harbor-goods', 'harbor-goods-ads', 'maple-prospect', 'quiet-studio'];
const banner = 'CONGELADA 2026-12-05: la fuente es DevOS\n';

function walk(dir: string): string[] {
  return readdirSync(dir).sort().flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

function snapshot(root: string): Record<string, { mode: number; bytes: string }> {
  return Object.fromEntries(walk(root).map((path) => [relative(root, path), { mode: statSync(path).mode, bytes: readFileSync(path).toString('base64') }]));
}

async function loadAll(tree: ImportTree): Promise<void> {
  await withImportOwner(async (owner) => {
    for (const name of valid) expect((await runCli(['import', join(tree.manifests, `${name}.json`), '--projects', tree.projects], owner.env)).code).toBe(0);
  });
}

const freeze = (tree: ImportTree) => runCli(['freeze', '--projects', tree.projects, '--archive', tree.manifests, '--date', '2026-12-05']);

describe('the freeze', () => {
  test('freezes every imported bitácora, skips the unlisted one, and archives the general bitácora and process', async () => {
    const tree = copyImportFixtures();
    const originals = Object.fromEntries(
      ['harbor-goods/bitacora.md', 'harbor-goods-ads/bitacora.md', 'harbor-goods-ads/bitacora-2025.md', 'maple-prospect/bitacora.md', 'quiet-studio/bitacora.md', 'unlisted/bitacora.md'].map((path) => [path, readFileSync(join(tree.projects, path), 'utf8')]),
    );
    const general = readFileSync(join(tree.root, 'bitacora.md'), 'utf8');
    await loadAll(tree);

    const run = await freeze(tree);
    expect(run.code, run.stdout + run.stderr).toBe(0);
    for (const path of ['harbor-goods/bitacora.md', 'harbor-goods-ads/bitacora.md', 'harbor-goods-ads/bitacora-2025.md', 'maple-prospect/bitacora.md', 'quiet-studio/bitacora.md']) {
      const full = join(tree.projects, path);
      expect(readFileSync(full, 'utf8')).toBe(banner + String(originals[path]));
      expect(statSync(full).mode & 0o222, path).toBe(0);
      expect(run.stdout.split('\n')).toContain(`${path}: frozen`);
    }
    expect(readFileSync(join(tree.projects, 'unlisted/bitacora.md'), 'utf8')).toBe(originals['unlisted/bitacora.md']);
    expect(run.stdout.split('\n')).toContain('unlisted/bitacora.md: not imported, left as it is');

    expect(existsSync(join(tree.root, 'bitacora.md'))).toBe(false);
    expect(readFileSync(join(tree.manifests, 'bitacora.md'), 'utf8')).toBe(banner + general);
    expect(statSync(join(tree.manifests, 'bitacora.md')).mode & 0o222).toBe(0);
    expect(existsSync(join(tree.root, 'process'))).toBe(false);
    expect(existsSync(join(tree.manifests, 'process', 'standup.md'))).toBe(true);

    const before = snapshot(tree.root);
    const again = await freeze(tree);
    expect(again.code, again.stdout + again.stderr).toBe(0);
    expect(again.stdout).not.toMatch(/: frozen$/m);
    expect(snapshot(tree.root)).toEqual(before);
  });

  test('names an older bitácora of a folder that was not imported, and leaves it as it is', async () => {
    const tree = copyImportFixtures();
    const older = join(tree.projects, 'unlisted', 'bitacora-2024.md');
    writeFileSync(older, '# Unlisted - Bitácora 2024\n');
    writeFileSync(join(tree.projects, '.DS_Store'), '');
    await loadAll(tree);
    const run = await freeze(tree);
    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(readFileSync(older, 'utf8')).toBe('# Unlisted - Bitácora 2024\n');
    expect(statSync(older).mode & 0o200).not.toBe(0);
    expect(run.stdout.split('\n')).toContain('unlisted/bitacora-2024.md: not imported, left as it is');
    expect(run.stdout.split('\n')).toContain('unlisted/bitacora.md: not imported, left as it is');
  });

  test.each([
    ['bitacora.md', 'bitacora-2025.md'],
    ['bitacora-2025.md', 'bitacora.md'],
  ])('an imported folder registering only %s still has %s frozen', async (registered, unregistered) => {
    const tree = copyImportFixtures();
    const manifest = JSON.parse(readFileSync(join(tree.manifests, 'harbor-goods-ads.json'), 'utf8')) as { documents: { path: string }[] };
    manifest.documents = manifest.documents.filter((document) => document.path === registered);
    for (const name of readdirSync(tree.manifests)) if (name.endsWith('.json')) rmSync(join(tree.manifests, name));
    const bytes = Buffer.from(JSON.stringify(manifest));
    writeFileSync(join(tree.manifests, 'harbor-goods-ads.json'), bytes);
    writeFileSync(join(tree.manifests, 'harbor-goods-ads.loaded.json'), JSON.stringify({ manifestSha256: createHash('sha256').update(bytes).digest('hex'), loadedAt: '2026-12-05T15:00:00Z', engagementId: 'eng_1', organizations: {}, contacts: {} }));
    const original = readFileSync(join(tree.projects, 'harbor-goods-ads', unregistered), 'utf8');
    const run = await freeze(tree);
    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(readFileSync(join(tree.projects, 'harbor-goods-ads', unregistered), 'utf8')).toBe(banner + original);
    expect(run.stdout.split('\n')).toContain(`harbor-goods-ads/${unregistered}: frozen`);
  });

  test('a missing process folder that is not in the archive stops it', async () => {
    const tree = copyImportFixtures();
    await loadAll(tree);
    rmSync(join(tree.root, 'process'), { recursive: true });
    const before = snapshot(tree.root);
    const run = await freeze(tree);
    expect(run.code).toBe(1);
    expect(run.stdout + run.stderr).toContain('process');
    expect(snapshot(tree.root)).toEqual(before);
  });

  test('a projects folder that does not exist stops it with a message and touches nothing', async () => {
    const tree = copyImportFixtures();
    await loadAll(tree);
    const before = snapshot(tree.root);
    const missing = join(tree.root, 'proyectos');
    const run = await runCli(['freeze', '--projects', missing, '--archive', tree.manifests, '--date', '2026-12-05']);
    expect(run.code).toBe(1);
    expect(run.stdout).toContain(`the projects folder does not exist: ${missing}`);
    expect(run.stderr).not.toMatch(/ENOENT|at /);
    expect(snapshot(tree.root)).toEqual(before);
  });

  test('a missing general bitácora that is not in the archive stops it', async () => {
    const tree = copyImportFixtures();
    await loadAll(tree);
    renameSync(join(tree.root, 'bitacora.md'), join(tree.root, 'otra.md'));
    expect((await freeze(tree)).code).toBe(1);
  });
});
