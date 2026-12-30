import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { main } from '../../../src/cli/main.ts';
import { pullMarker, readConfig } from '../../../src/server/config.ts';
import { startOwner } from '../../../src/server/owner.ts';
import { testTokens, withAuthOwner } from '../../support/auth.ts';
import { httpClient } from '../../support/doors.ts';

const folders: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'devos-test-'));
  folders.push(dir);
  return dir;
}

async function run(args: string[], url: string, token: string, env: Record<string, string> = {}): Promise<{ code: number; out: string }> {
  const lines: string[] = [];
  const capture = (line: unknown): void => { lines.push(String(line)); };
  const log = vi.spyOn(console, 'log').mockImplementation(capture);
  const error = vi.spyOn(console, 'error').mockImplementation(capture);
  try {
    const code = await main(['pull-backup', ...args], { ...env, DEVOS_SERVER_URL: url, DEVOS_KEYCHAIN_ITEM: 'devos-test' }, { readSecret: () => Promise.resolve(token) });
    return { code, out: lines.join('\n') };
  } finally {
    log.mockRestore();
    error.mockRestore();
  }
}

describe('devos pull-backup (FR-021)', () => {
  test('pulls the latest backup, checks it and confirms; a second run downloads nothing', async () => {
    const dir = folder();
    await withAuthOwner(async (doors) => {
      await doors.http.post('/backups', '{}');
      const url = `http://127.0.0.1:${String(doors.owner.port)}`;
      const first = await run(['--dir', dir], url, testTokens.mac);
      expect(first.code).toBe(0);
      const [name] = readdirSync(dir).filter((file) => file !== pullMarker);
      expect(name).toMatch(/^devos-.*\.sqlite$/);
      expect(first.out).toContain(`backup: ${join(dir, name ?? '')}`);
      const copy = new Database(join(dir, name ?? ''), { readonly: true });
      expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
      copy.close();
      const pulls = JSON.parse(readFileSync(join(doors.dataDir, 'pulls.json'), 'utf8')) as { name: string; sha256: string };
      expect(pulls.name).toBe(name);
      expect(pulls.sha256).toBe(createHash('sha256').update(readFileSync(join(dir, name ?? ''))).digest('hex'));

      const before = statSync(join(dir, name ?? '')).mtimeMs;
      const second = await run(['--dir', dir], url, testTokens.mac);
      expect(second.code).toBe(0);
      expect(second.out).toContain(`already here: ${String(name)}`);
      expect(statSync(join(dir, name ?? '')).mtimeMs).toBe(before);
      expect(readdirSync(dir).filter((file) => file !== pullMarker)).toEqual([name]);
    });
  });

  test('a different file with the same name is never replaced, and nothing is confirmed', async () => {
    const dir = folder();
    await withAuthOwner(async (doors) => {
      const taken = await doors.http.post('/backups', '{}');
      const { name } = JSON.parse(taken.text) as { name: string };
      writeFileSync(join(dir, name), 'a local backup that is not this one');
      const url = `http://127.0.0.1:${String(doors.owner.port)}`;
      const result = await run(['--dir', dir], url, testTokens.mac);
      expect(result.code).toBe(1);
      expect(result.out).toContain(`a different file already exists with the name ${name}`);
      expect(readFileSync(join(dir, name), 'utf8')).toBe('a local backup that is not this one');
      expect(readdirSync(dir)).toEqual([name]);
      expect(existsSync(join(doors.dataDir, 'pulls.json'))).toBe(false);
    });
  });

  test('a server that refuses the token exits 5 and writes nothing', async () => {
    const dir = folder();
    await withAuthOwner(async (doors) => {
      await doors.http.post('/backups', '{}');
      const refused = await run(['--dir', dir], `http://127.0.0.1:${String(doors.owner.port)}`, 'test-wrong-token-made-up');
      expect(refused.code).toBe(5);
      expect(readdirSync(dir)).toEqual([]);
    });
  });

  test('a stopped server exits 4', async () => {
    const dir = folder();
    expect((await run(['--dir', dir], 'http://127.0.0.1:1', testTokens.mac)).code).toBe(4);
    expect(readdirSync(dir)).toEqual([]);
  });

  test('a download whose bytes do not match leaves no file and exits 1', async () => {
    const dir = folder();
    const confirmed: string[] = [];
    const server = createServer((request, response) => {
      if (request.url === '/backups/latest') {
        response.writeHead(200, { 'content-type': 'application/vnd.sqlite3', 'x-devos-backup-name': 'devos-2026-12-09.sqlite', 'x-devos-backup-sha256': '0'.repeat(64) });
        response.end(Buffer.from('not the right bytes'));
        return;
      }
      confirmed.push(request.url ?? '');
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('{}');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const result = await run(['--dir', dir], `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`, testTokens.mac);
      expect(result.code).toBe(1);
      expect(readdirSync(dir)).toEqual([]);
      expect(confirmed).toEqual([]);
      expect(existsSync(join(dir, 'devos-2026-12-09.sqlite.partial'))).toBe(false);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test('a name that tries to leave the folder is refused', async () => {
    const dir = folder();
    const server = createServer((_request, response) => {
      response.writeHead(200, { 'x-devos-backup-name': '../escape.sqlite', 'x-devos-backup-sha256': '0'.repeat(64) });
      response.end('x');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      expect((await run(['--dir', dir], `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`, testTokens.mac)).code).toBe(1);
      expect(existsSync(join(dir, '..', 'escape.sqlite'))).toBe(false);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test('a development standup on the day of a pull leaves the pull folder alone (T081)', async () => {
    const home = folder();
    const instant = new Date('2026-12-09T15:00:00Z');
    const now = (): Date => instant;
    const pulled = join(home, 'DevOS-backups');
    await withAuthOwner(async (doors) => {
      const url = `http://127.0.0.1:${String(doors.owner.port)}`;
      await doors.http.post('/backups', '{}');
      const first = await run([], url, testTokens.mac, { HOME: home });
      expect(first.code).toBe(0);
      expect(existsSync(join(pulled, pullMarker))).toBe(true);

      const config = readConfig({ DEVOS_DATA_DIR: folder(), DEVOS_PORT: '0', HOME: home }, folder());
      expect(config.backupDir).toBe(join(home, 'DevOS-dev-backups'));
      const development = await startOwner(config, { now });
      try {
        await httpClient(development.port).call('standup', {});
      } finally {
        await development.stop();
      }
      expect(existsSync(join(home, 'DevOS-dev-backups', 'devos-2026-12-09.sqlite'))).toBe(true);
      expect(existsSync(join(pulled, 'devos-2026-12-09.sqlite'))).toBe(false);

      await doors.http.call('standup', {});
      for (const name of readdirSync(doors.backupDir)) if (name.includes('T')) rmSync(join(doors.backupDir, name));
      const second = await run([], url, testTokens.mac, { HOME: home });
      expect(second.code).toBe(0);
      expect(second.out).toContain(`backup: ${join(pulled, 'devos-2026-12-09.sqlite')}`);
    }, { now });
  });
});
