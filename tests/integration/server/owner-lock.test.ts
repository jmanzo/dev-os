import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { foreignOpen } from '../../support/foreign-process.ts';
import { killOwnerProcesses, runOwnerOnce, startOwnerProcess } from '../../support/owner-process.ts';

let dataDir: string;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'devos-test-'));
});

afterEach(() => {
  killOwnerProcesses();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('one owner holds the file (US1, guarantees 1 and 2)', () => {
  test('a second owner exits 3 with the message, and the first keeps answering', async () => {
    const first = await startOwnerProcess({ dataDir });
    const second = await runOwnerOnce({ DEVOS_DATA_DIR: dataDir, DEVOS_PORT: '0' });
    expect(second.code).toBe(3);
    expect(second.stderr).toContain(`devos: database is owned by another process: ${join(dataDir, 'devos.sqlite')}`);
    const answer = await fetch(`http://127.0.0.1:${String(first.port)}/operations`);
    expect(answer.status).toBeLessThan(500);
  });

  test('another process that reads or writes the file gets SQLITE_BUSY', async () => {
    await startOwnerProcess({ dataDir });
    const path = join(dataDir, 'devos.sqlite');
    expect(await foreignOpen(path, 'read')).toEqual({ ok: false, code: 'SQLITE_BUSY' });
    expect(await foreignOpen(path, 'write')).toEqual({ ok: false, code: 'SQLITE_BUSY' });
  });

  test('the lock is still held between requests', async () => {
    await startOwnerProcess({ dataDir });
    const path = join(dataDir, 'devos.sqlite');
    expect(await foreignOpen(path, 'read')).toEqual({ ok: false, code: 'SQLITE_BUSY' });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await foreignOpen(path, 'read')).toEqual({ ok: false, code: 'SQLITE_BUSY' });
  });

  test('after SIGTERM the same process can open the file and read it', async () => {
    const owner = await startOwnerProcess({ dataDir });
    expect(await owner.stop()).toBe(0);
    expect(await foreignOpen(join(dataDir, 'devos.sqlite'), 'read')).toEqual({ ok: true, count: 0 });
  });
});
