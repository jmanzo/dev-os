import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { readDomainNames } from '../support/glossary.ts';

const sample = [
  '# Sample',
  '',
  '**Engagement role**:',
  'The part a contact plays: `client`, `collaborator` or `third_party`.',
  '',
  '**Close-out**:',
  'The end of an engagement, with a **bold** word mid-sentence.',
  '',
  '**QA**:',
  'Quality assurance. Values `no_response`, `low`, `referido de X`, `claude-code`.',
  '',
  '**Organization**:',
  'A company.',
  '',
].join('\n');

const folders: string[] = [];

function writeSample(contents: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'devos-unit-'));
  folders.push(dir);
  const path = join(dir, 'GLOSSARY.md');
  writeFileSync(path, contents);
  return path;
}

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('readDomainNames', () => {
  test('turns terms into snake_case names', () => {
    const names = readDomainNames(writeSample(sample));
    for (const name of ['engagement_role', 'close_out', 'qa', 'organization']) {
      expect(names.has(name), name).toBe(true);
    }
  });

  test('includes backticked values that are plain snake_case', () => {
    const names = readDomainNames(writeSample(sample));
    for (const name of ['client', 'collaborator', 'third_party', 'no_response', 'low']) {
      expect(names.has(name), name).toBe(true);
    }
  });

  test('skips backticked values with spaces or other symbols', () => {
    const names = readDomainNames(writeSample(sample));
    expect(names.has('referido de X')).toBe(false);
    expect(names.has('claude-code')).toBe(false);
  });

  test('ignores a bold word in the middle of a sentence', () => {
    const names = readDomainNames(writeSample(sample));
    expect(names.has('bold')).toBe(false);
  });

  test('reads the real GLOSSARY.md', () => {
    const names = readDomainNames(fileURLToPath(new URL('../../GLOSSARY.md', import.meta.url)));
    for (const name of ['organization', 'contact', 'engagement', 'engagement_contact', 'engagement_role']) {
      expect(names.has(name), name).toBe(true);
    }
  });

  test('names the subject and void terms of the event store', () => {
    const names = readDomainNames(fileURLToPath(new URL('../../GLOSSARY.md', import.meta.url)));
    for (const name of ['subject', 'subject_kind', 'void', 'event_voided', 'engagement', 'organization', 'contact']) {
      expect(names.has(name), name).toBe(true);
    }
  });
});
