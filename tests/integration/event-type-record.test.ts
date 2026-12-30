import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, test } from 'vitest';
import type { ShippedRecord } from '../../src/core/events/shipped-record.ts';
import { checkRecordGrows, recordOnMain } from '../support/shipped-record-git.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const recordFile = 'src/core/events/shipped-event-types.json';
const folders: string[] = [];

const withNote: ShippedRecord = {
  event_voided: {
    subjectKinds: ['agent', 'contact', 'engagement', 'organization'],
    fields: { note: { kind: 'text', optional: true }, reason: { kind: 'text', optional: false } },
  },
};
const withoutNote: ShippedRecord = {
  event_voided: {
    subjectKinds: ['agent', 'contact', 'engagement', 'organization'],
    fields: { reason: { kind: 'text', optional: false } },
  },
};

function git(cwd: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, stdio: 'pipe' });
}

function repositoryWithRecord(record: ShippedRecord): string {
  const dir = mkdtempSync(join(tmpdir(), 'devos-test-'));
  folders.push(dir);
  git(dir, 'init', '-q', '-b', 'main');
  mkdirSync(join(dir, 'src/core/events'), { recursive: true });
  writeFileSync(join(dir, recordFile), JSON.stringify(record));
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'record');
  return dir;
}

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('the shipped record only grows (rule 6)', () => {
  test('a working record without a field that main has is reported', () => {
    const dir = repositoryWithRecord(withNote);
    expect(checkRecordGrows(recordOnMain(dir), withoutNote)).toEqual(['event_voided.note']);
  });

  test('a working record that adds a type reports nothing', () => {
    const dir = repositoryWithRecord(withoutNote);
    const grown: ShippedRecord = { ...withoutNote, event_other: { subjectKinds: ['contact'], fields: {} } };
    expect(checkRecordGrows(recordOnMain(dir), grown)).toEqual([]);
  });

  test('the accepted removal of agent passes, and any other removed kind is still reported', () => {
    const dir = repositoryWithRecord(withoutNote);
    const withoutAgent: ShippedRecord = { event_voided: { ...withoutNote.event_voided, subjectKinds: ['contact', 'engagement', 'organization'] } } as ShippedRecord;
    expect(checkRecordGrows(recordOnMain(dir), withoutAgent)).toEqual([]);
    const withoutContact: ShippedRecord = { event_voided: { ...withoutNote.event_voided, subjectKinds: ['engagement', 'organization'] } } as ShippedRecord;
    expect(checkRecordGrows(recordOnMain(dir), withoutContact)).toEqual(['event_voided']);
  });

  test('a repository whose main has no record has nothing to protect', () => {
    const dir = mkdtempSync(join(tmpdir(), 'devos-test-'));
    folders.push(dir);
    git(dir, 'init', '-q', '-b', 'main');
    git(dir, 'commit', '-q', '--allow-empty', '-m', 'empty');
    expect(recordOnMain(dir)).toBeUndefined();
  });

  test('the real repository passes', () => {
    const working = JSON.parse(readFileSync(join(root, recordFile), 'utf8')) as ShippedRecord;
    expect(checkRecordGrows(recordOnMain(root), working)).toEqual([]);
  });
});
