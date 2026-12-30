import { cpSync, existsSync, chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { killOwnerProcesses, runOwnerOnce, startOwnerProcess } from '../../support/owner-process.ts';

const folders: string[] = [];

function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'devos-test-'));
  folders.push(dir);
  return dir;
}

afterEach(() => {
  killOwnerProcesses();
  for (const dir of folders.splice(0)) {
    chmodSync(dir, 0o755);
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('the owner refuses to start on a bad configuration (exit 2)', () => {
  test('a data directory that does not exist', async () => {
    const missing = join(folder(), 'nowhere');
    const result = await runOwnerOnce({ DEVOS_DATA_DIR: missing });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain(`devos: missing_data_dir: ${missing}`);
    expect(existsSync(missing)).toBe(false);
  });

  test.skipIf(process.getuid?.() === 0)('a data directory without write permission', async () => {
    const dir = folder();
    chmodSync(dir, 0o555);
    const result = await runOwnerOnce({ DEVOS_DATA_DIR: dir });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain(`devos: unwritable_data_dir: ${dir}`);
    expect(existsSync(join(dir, 'devos.sqlite'))).toBe(false);
  });

  test('a data directory under a synced location (FR-005)', async () => {
    const home = folder();
    const dir = join(home, 'Documents', 'devos-test');
    mkdirSync(dir, { recursive: true });
    const result = await runOwnerOnce({ DEVOS_DATA_DIR: dir, HOME: home });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain(`devos: synced_data_dir: ${dir}`);
    expect(existsSync(join(dir, 'devos.sqlite'))).toBe(false);
  });

  test('a data directory inside a git working tree that git does not ignore (FR-020)', async () => {
    const root = folder();
    mkdirSync(join(root, '.git'));
    const dir = join(root, 'store');
    mkdirSync(dir);
    const result = await runOwnerOnce({ DEVOS_DATA_DIR: dir });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain(`devos: versioned_data_dir: ${dir}`);
    expect(existsSync(join(dir, 'devos.sqlite'))).toBe(false);
  });

  test('a data directory that is a symlink into a synced location', async () => {
    const home = folder();
    const target = join(home, 'Documents', 'devos-test');
    mkdirSync(target, { recursive: true });
    const link = join(folder(), 'data');
    symlinkSync(target, link);
    const result = await runOwnerOnce({ DEVOS_DATA_DIR: link, HOME: home });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain(`devos: synced_data_dir: ${link}`);
    expect(existsSync(join(target, 'devos.sqlite'))).toBe(false);
  });

  test('the same directory without the synced parent starts normally', async () => {
    const home = folder();
    const dir = join(home, 'projects', 'devos-test');
    mkdirSync(dir, { recursive: true });
    const owner = await startOwnerProcess({ dataDir: dir, env: { HOME: home } });
    expect(owner.port).toBeGreaterThan(0);
  });
});

describe('the owner refuses to start when a process file is missing (FR-028)', () => {
  test('it stops at startup with the path of the missing file, and creates no database', async () => {
    const dataDir = folder();
    const skills = join(folder(), 'skills');
    cpSync(new URL('../../../skills', import.meta.url), skills, { recursive: true });
    rmSync(join(skills, 'close-task.md'));
    const result = await runOwnerOnce({ DEVOS_DATA_DIR: dataDir, DEVOS_PORT: '0', DEVOS_TEST_SKILLS_DIR: skills }, { testTypes: true });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(join(skills, 'close-task.md'));
    expect(existsSync(join(dataDir, 'devos.sqlite'))).toBe(false);
  });
});

describe('a startup failure prints no error message (FR-017, FR-010)', () => {
  test('it exits 1 printing the class name only, never the message', async () => {
    const secret = 'made-up-startup-secret-5d1e';
    const result = await runOwnerOnce({ DEVOS_DATA_DIR: folder(), DEVOS_PORT: '0', DEVOS_TEST_START_FAILURE: `boom ${secret}` }, { testTypes: true });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('devos: failure: Error');
    expect(result.stderr).not.toContain(secret);
  });
});

describe('the owner refuses to listen outside loopback without auth (FR-012, R5)', () => {
  test('DEVOS_HOST=0.0.0.0 with no auth variables exits 2, names the host and creates no database', async () => {
    const dataDir = folder();
    const result = await runOwnerOnce({ DEVOS_DATA_DIR: dataDir, DEVOS_HOST: '0.0.0.0', DEVOS_PORT: '0' });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('devos: missing_auth: 0.0.0.0');
    expect(existsSync(join(dataDir, 'devos.sqlite'))).toBe(false);
  });

  test('with the auth variables and a made-up signing key it listens', async () => {
    const owner = await startOwnerProcess({
      dataDir: folder(),
      host: '0.0.0.0',
      env: {
        DEVOS_PUBLIC_URL: 'https://devos-test.fly.dev',
        DEVOS_SIGNING_KEY: Buffer.alloc(32, 9).toString('base64'),
        DEVOS_GITHUB_CLIENT_ID: 'test-client-id',
        DEVOS_GITHUB_CLIENT_SECRET: 'test-client-secret',
        DEVOS_GITHUB_USER_ID: '1001',
      },
    });
    expect(owner.port).toBeGreaterThan(0);
    const response = await fetch(`http://127.0.0.1:${String(owner.port)}/status`, { headers: { host: 'devos-test.fly.dev' } });
    expect(response.status).toBe(401);
  });
});
