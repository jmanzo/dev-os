import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const fixtureTree = 'fixtures/import_manifest/';
const historyTree = 'fixtures/history_list/';

function parsed(text: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(text) as unknown;
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

function looksLikeManifest(value: Record<string, unknown> | undefined): boolean {
  return value?.manifest === 1 && 'folder' in value;
}

export function findManifestFiles(files: readonly string[], read: (file: string) => string): string[] {
  return files.filter((file) => {
    if (file.endsWith('.loaded.json') || file.endsWith('.receipt.json')) return true;
    if (!file.endsWith('.json')) return false;
    const value = file.startsWith(fixtureTree) || file.startsWith(historyTree) ? undefined : parsed(read(file));
    return looksLikeManifest(value) || (value !== undefined && 'history' in value);
  });
}

describe('no import manifest, history list or receipt is tracked in the repository (FR-023)', () => {
  test('the rule bites: a manifest outside the fixtures and any receipt are reported', () => {
    const files: Record<string, string> = {
      'docs/client.json': JSON.stringify({ manifest: 1, folder: 'real-client' }),
      'docs/other.json': JSON.stringify({ manifest: 1 }),
      'fixtures/import_manifest/manifests/a.json': JSON.stringify({ manifest: 1, folder: 'a' }),
      'fixtures/import_manifest/manifests/a.loaded.json': '{}',
      'package.json': '{"name":"x"}',
      'broken.json': '{',
      'docs/list.json': JSON.stringify({ history: 1 }),
      'docs/list.receipt.json': '{}',
      'fixtures/history_list/history.json': JSON.stringify({ history: 1 }),
    };
    expect(findManifestFiles(Object.keys(files), (file) => files[file] ?? '')).toEqual([
      'docs/client.json',
      'fixtures/import_manifest/manifests/a.loaded.json',
      'docs/list.json',
      'docs/list.receipt.json',
    ]);
  });

  test('the tracked files hold none', () => {
    const listed = spawnSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' });
    expect(listed.status).toBe(0);
    const files = listed.stdout.split('\n').filter((file) => file !== '');
    expect(findManifestFiles(files, (file) => readFileSync(join(root, file), 'utf8'))).toEqual([]);
  });
});
