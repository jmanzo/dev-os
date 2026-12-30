import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect } from 'vitest';
import { openTestDatabase, test } from '../support/temp-database.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const dataFolder = join(root, 'data');
let passedPath = '';
let failedPath = '';
const folders: string[] = [];

afterAll(() => {
  for (const dir of folders) rmSync(dir, { recursive: true, force: true });
});

test('empty migration runs on a temporary database', ({ tempDatabase }) => {
  passedPath = tempDatabase.path;
  expect(tempDatabase.path.startsWith(tmpdir())).toBe(true);
  expect(basename(dirname(tempDatabase.path))).toMatch(/^devos-test-/);
  expect(tempDatabase.db.prepare('SELECT number, name FROM schema_migration ORDER BY number').get()).toEqual({
    number: 1,
    name: 'empty',
  });
});

describe.concurrent('parallel tests', () => {
  const paths: string[] = [];

  test('first sees only its own row', ({ tempDatabase }) => {
    paths.push(tempDatabase.path);
    tempDatabase.db.exec('CREATE TABLE scratch (value TEXT); INSERT INTO scratch VALUES (\'one\');');
    expect(tempDatabase.db.prepare('SELECT value FROM scratch').all()).toEqual([{ value: 'one' }]);
  });

  test('second sees only its own row', ({ tempDatabase }) => {
    paths.push(tempDatabase.path);
    tempDatabase.db.exec('CREATE TABLE scratch (value TEXT); INSERT INTO scratch VALUES (\'two\');');
    expect(tempDatabase.db.prepare('SELECT value FROM scratch').all()).toEqual([{ value: 'two' }]);
  });

  afterAll(() => {
    expect(new Set(paths).size).toBe(2);
  });
});

test.fails('a failing test still gets its database removed afterwards', ({ tempDatabase }) => {
  failedPath = tempDatabase.path;
  throw new Error('deliberate failure');
});

test('the databases of finished tests are gone', () => {
  expect(passedPath).not.toBe('');
  expect(failedPath).not.toBe('');
  expect(existsSync(dirname(passedPath))).toBe(false);
  expect(existsSync(dirname(failedPath))).toBe(false);
});

describe('openTestDatabase', () => {
  test('refuses a path under data/', () => {
    expect(() => openTestDatabase(join(dataFolder, 'x.sqlite'))).toThrow(/refusing to open a database under data\//);
  });

  test('refuses a path that reaches data/ through ..', () => {
    expect(() => openTestDatabase(join(dataFolder, '..', 'data', 'x.sqlite'))).toThrow(/refusing to open a database under data\//);
  });

  test('refuses a path inside a symlink that points at data/', () => {
    mkdirSync(dataFolder, { recursive: true });
    const folder = mkdtempSync(join(tmpdir(), 'devos-test-'));
    folders.push(folder);
    symlinkSync(dataFolder, join(folder, 'link'));
    expect(() => openTestDatabase(join(folder, 'link', 'x.sqlite'))).toThrow(/refusing to open a database under data\//);
  });
});
