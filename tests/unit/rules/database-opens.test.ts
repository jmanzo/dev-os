import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { scanForDatabaseOpens } from '../../support/database-open-scan.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const folders: string[] = [];

function seeded(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'devos-unit-'));
  folders.push(dir);
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), contents);
  }
  return dir;
}

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('only the owner opens the database file (FR-004)', () => {
  test('an open in tooling is reported with file and line', () => {
    expect(scanForDatabaseOpens(seeded({ 'tooling/x.ts': "openDatabase('x');\n" }))).toEqual(['tooling/x.ts:1']);
  });

  test('an open elsewhere in src/server is reported', () => {
    const dir = seeded({ 'src/server/other.ts': "const a = 1;\nconst db = new Database('x');\n" });
    expect(scanForDatabaseOpens(dir)).toEqual(['src/server/other.ts:2']);
  });

  test('openOwnedDatabase outside the allowed files is reported', () => {
    expect(scanForDatabaseOpens(seeded({ 'src/core/a.ts': "openOwnedDatabase('x');" }))).toEqual(['src/core/a.ts:1']);
  });

  test('the same calls inside the two allowed files are not reported', () => {
    const dir = seeded({
      'src/core/db/open-database.ts': "new Database('x'); openDatabase('y');",
      'src/server/owner.ts': "openOwnedDatabase('x');",
    });
    expect(scanForDatabaseOpens(dir)).toEqual([]);
  });

  test('in src/cli, openOwnedDatabase is allowed only in restore.ts (ADR 0017), and no other open anywhere', () => {
    const dir = seeded({
      'src/cli/restore.ts': "openOwnedDatabase('x');\nnew Database('y');\n",
      'src/cli/drill.ts': "openOwnedDatabase('x');\n",
      'src/cli/import.ts': "openDatabase('x');\n",
    });
    expect(scanForDatabaseOpens(dir)).toEqual(['src/cli/drill.ts:1', 'src/cli/import.ts:1', 'src/cli/restore.ts:2']);
  });

  test('calls in tests are ignored', () => {
    expect(scanForDatabaseOpens(seeded({ 'tests/x.ts': "openDatabase('x');" }))).toEqual([]);
  });

  test('the real repository reports nothing', () => {
    expect(scanForDatabaseOpens(root)).toEqual([]);
  });
});
