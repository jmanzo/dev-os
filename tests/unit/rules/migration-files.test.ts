import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, test } from 'vitest';

const validName = /^\d{4}_[a-z0-9_]+\.sql$/;
const rollbackMarker = /^\s*--\s*(down|rollback)/i;

function findMigrationFileViolations(dir: string): string[] {
  return readdirSync(dir)
    .filter((fileName) => fileName !== '.gitkeep')
    .filter(
      (fileName) =>
        !validName.test(fileName) ||
        readFileSync(join(dir, fileName), 'utf8')
          .split('\n')
          .some((line) => rollbackMarker.test(line)),
    )
    .sort();
}

const folders: string[] = [];

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

test('reports names that are not forward-only migrations and rollback markers', () => {
  const dir = mkdtempSync(join(tmpdir(), 'devos-unit-'));
  folders.push(dir);
  writeFileSync(join(dir, '0001_ok.sql'), 'CREATE TABLE a (id INTEGER);');
  writeFileSync(join(dir, '0002_x.down.sql'), 'DROP TABLE a;');
  writeFileSync(join(dir, 'undo_0003.sql'), 'DROP TABLE a;');
  writeFileSync(join(dir, '0004_y.sql'), 'CREATE TABLE y (id INTEGER);\n-- rollback\nDROP TABLE y;');
  expect(findMigrationFileViolations(dir)).toEqual(['0002_x.down.sql', '0004_y.sql', 'undo_0003.sql']);
});

test('the real migrations folder is forward only', () => {
  const dir = fileURLToPath(new URL('../../../migrations', import.meta.url));
  mkdirSync(dir, { recursive: true });
  expect(findMigrationFileViolations(dir)).toEqual([]);
});
