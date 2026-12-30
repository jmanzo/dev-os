import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { copyImportFixtures, removeTempFolders, withImportOwner } from '../support/import-setup.ts';
import { killOwnerProcesses, startOwnerProcess } from '../support/owner-process.ts';
import { runCli } from '../support/run-cli.ts';

const hostileShell: Record<string, string> = {
  DEVOS_SERVER_URL: 'https://devos-test.invalid',
  DEVOS_KEYCHAIN_ITEM: 'devos-test-absent',
};
const valid = ['harbor-goods', 'harbor-goods-ads', 'maple-prospect', 'quiet-studio'];
const saved = new Map<string, string | undefined>();

function setShell(values: Record<string, string>): void {
  for (const [key, value] of Object.entries(values)) {
    if (!saved.has(key)) saved.set(key, process.env[key]);
    process.env[key] = value;
  }
}

function restoreShell(keys: readonly string[]): void {
  for (const key of keys) {
    const value = saved.get(key);
    if (value === undefined) Reflect.deleteProperty(process.env, key);
    else process.env[key] = value;
    saved.delete(key);
  }
}

beforeAll(() => {
  setShell(hostileShell);
});

afterAll(() => {
  restoreShell(Object.keys(hostileShell));
});

afterEach(() => {
  killOwnerProcesses();
  removeTempFolders();
});

describe('a shell set to a remote server does not reach the processes a test starts (ENG-154)', () => {
  test("the drill compares a fresh backup with the test's own server", async () => {
    const tree = copyImportFixtures();
    await withImportOwner(async (owner) => {
      for (const name of valid) {
        const run = await runCli(['import', join(tree.manifests, `${name}.json`), '--projects', tree.projects], owner.env);
        expect(run.code, run.stdout + run.stderr).toBe(0);
      }
      const today = ((await owner.call('standup', {})) as { today: string }).today;
      const same = await runCli(['drill', join(owner.backupDir, `devos-${today}.sqlite`)], owner.env);
      expect(same.code, same.stdout + same.stderr).toBe(0);
      expect(same.stdout).toContain('same');
    });
  });

  test('without a live server the drill exits 4', async () => {
    const tree = copyImportFixtures();
    const backup = join(tree.root, 'devos-2026-12-05.sqlite');
    writeFileSync(backup, '');
    const run = await runCli(['drill', backup], { DEVOS_PORT: '1', DEVOS_DATA_DIR: tmpdir(), DEVOS_BACKUP_DIR: join(tmpdir(), 'devos-test-none') });
    expect(run.code, run.stdout + run.stderr).toBe(4);
  });

  test("a test server ignores the shell's sign-in settings", async () => {
    const signIn: Record<string, string> = {
      DEVOS_PUBLIC_URL: 'https://devos-test.invalid',
      DEVOS_SIGNING_KEY: randomBytes(32).toString('base64'),
      DEVOS_GITHUB_CLIENT_ID: 'devos-test-client',
      DEVOS_GITHUB_CLIENT_SECRET: 'devos-test-secret',
      DEVOS_GITHUB_USER_ID: '1',
      DEVOS_TOKEN_SHELL: 'shell-token',
    };
    const dataDir = mkdtempSync(join(tmpdir(), 'devos-test-'));
    setShell(signIn);
    try {
      const { port } = await startOwnerProcess({ dataDir });
      const response = await fetch(`http://127.0.0.1:${String(port)}/operations/standup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      expect(response.status).toBe(200);
    } finally {
      restoreShell(Object.keys(signIn));
      killOwnerProcesses();
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  test('a test that passes its own loopback address keeps it', async () => {
    await withImportOwner(async (owner) => {
      const own = await runCli(['check-paths'], { ...owner.env, DEVOS_SERVER_URL: `http://127.0.0.1:${String(owner.port)}` });
      const local = await runCli(['check-paths'], owner.env);
      expect(own.code, own.stdout + own.stderr).toBe(local.code);
      expect(own.stderr).not.toMatch(/keychain|devos-test-absent/i);
    });
  });
});
