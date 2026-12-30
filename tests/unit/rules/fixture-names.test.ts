import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, test } from 'vitest';
import { readDomainNames } from '../../support/glossary.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const allowed = readDomainNames(join(root, 'GLOSSARY.md'));
const folders: string[] = [];

function findFixtureNameViolations(dir: string, names: ReadonlySet<string>): string[] {
  return readdirSync(dir)
    .filter((fileName) => fileName !== '.gitkeep')
    .filter((fileName) => !(statSync(join(dir, fileName)).isDirectory() && names.has(fileName)))
    .filter((fileName) => !fileName.endsWith('.json') || !names.has(fileName.slice(0, -'.json'.length)))
    .sort();
}

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

test('reports a fixture file not named after a domain name', () => {
  const dir = mkdtempSync(join(tmpdir(), 'devos-unit-'));
  folders.push(dir);
  writeFileSync(join(dir, 'organization.json'), '[]');
  writeFileSync(join(dir, 'deal.json'), '[]');
  expect(findFixtureNameViolations(dir, allowed)).toEqual(['deal.json']);
});

test('a folder named after a domain name is allowed and its contents are not checked', () => {
  const dir = mkdtempSync(join(tmpdir(), 'devos-unit-'));
  folders.push(dir);
  mkdirSync(join(dir, 'import_manifest', 'manifests'), { recursive: true });
  writeFileSync(join(dir, 'import_manifest', 'manifests', 'anything.json'), '{}');
  mkdirSync(join(dir, 'drafts'));
  expect(findFixtureNameViolations(dir, allowed)).toEqual(['drafts']);
});

test('the real fixtures are named after domain names and cover the core entities', () => {
  const dir = join(root, 'fixtures');
  for (const fileName of ['organization', 'contact', 'engagement', 'engagement_contact']) {
    expect(existsSync(join(dir, `${fileName}.json`)), `${fileName}.json`).toBe(true);
  }
  expect(findFixtureNameViolations(dir, allowed)).toEqual([]);
});
