import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { notPulled, readPulls, writePulls } from '../../../src/core/daily/pulls.ts';

const folders: string[] = [];
afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('notPulled (R9, FR-022)', () => {
  test('two calendar days after the last pull raises the alert with its date', () => {
    expect(notPulled({ lastPulled: '2026-12-07', oldestBackup: '2026-12-01', today: '2026-12-09', required: true })).toEqual({ kind: 'backup_not_pulled', lastPulled: '2026-12-07' });
  });

  test('one day after it, none', () => {
    expect(notPulled({ lastPulled: '2026-12-07', oldestBackup: '2026-12-01', today: '2026-12-08', required: true })).toBeNull();
  });

  test('with no pull, it counts from the oldest backup', () => {
    expect(notPulled({ lastPulled: null, oldestBackup: '2026-12-06', today: '2026-12-08', required: true })).toEqual({ kind: 'backup_not_pulled', lastPulled: null });
    expect(notPulled({ lastPulled: null, oldestBackup: '2026-12-07', today: '2026-12-08', required: true })).toBeNull();
  });

  test('with no pull and no backup, none', () => {
    expect(notPulled({ lastPulled: null, oldestBackup: null, today: '2026-12-09', required: true })).toBeNull();
  });

  test('when not required, none', () => {
    expect(notPulled({ lastPulled: '2026-11-01', oldestBackup: '2026-11-01', today: '2026-12-09', required: false })).toBeNull();
  });
});

describe('the pull record', () => {
  test('is written whole and read back; a missing file reads as null', () => {
    const dir = mkdtempSync(join(tmpdir(), 'devos-unit-'));
    folders.push(dir);
    const path = join(dir, 'pulls.json');
    expect(readPulls(path)).toBeNull();
    const record = { name: 'devos-2026-12-09.sqlite', sha256: 'a'.repeat(64), pulledAt: '2026-12-09T18:02:11.000Z' };
    writePulls(path, record);
    expect(readPulls(path)).toEqual(record);
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(record);
    expect(readdirSync(dir)).toEqual(['pulls.json']);
  });
});
