import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { rawRequest } from '../../support/http-calls.ts';
import type { RawResponse } from '../../support/http-calls.ts';
import { killOwnerProcesses, runOwnerOnce, startOwnerProcess } from '../../support/owner-process.ts';
import { withOwner } from '../../support/doors.ts';

const subject = { kind: 'engagement', id: 'eng-001' };
const folders: string[] = [];

afterEach(() => {
  killOwnerProcesses();
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as { port: number }).port;
      server.close(() => { resolve(port); });
    });
  });
}

function hasLsof(): boolean {
  try {
    execFileSync('lsof', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function noCorsHeaders(response: RawResponse): void {
  expect(Object.keys(response.headers).filter((name) => name.startsWith('access-control-'))).toEqual([]);
}

describe('the doors answer only on this Mac (US5)', () => {
  test('both doors answer a request from the same machine', async () => {
    await withOwner(async ({ http, mcp }) => {
      expect(await http.call('read_events', { subject })).toMatchObject({ status: 'ok' });
      expect(await mcp.call('read_events', { subject })).toMatchObject({ status: 'ok' });
    });
  });

  test('the server listens on 127.0.0.1 only', async () => {
    await withOwner(({ owner }) => {
      expect((owner.server.address() as { address: string }).address).toBe('127.0.0.1');
    });
  });

  test.skipIf(!hasLsof())('lsof shows the child process listening on 127.0.0.1 only', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'devos-test-'));
    folders.push(dataDir);
    const owner = await startOwnerProcess({ dataDir });
    const listing = execFileSync('lsof', ['-nP', `-iTCP:${String(owner.port)}`, '-sTCP:LISTEN'], { encoding: 'utf8' });
    expect(listing).toContain(`127.0.0.1:${String(owner.port)}`);
    expect(listing).not.toContain(`*:${String(owner.port)}`);
  });

  test('without auth, the public Host is refused with 421 not_local, and the default start opens <dataDir>/devos.sqlite', async () => {
    await withOwner(async ({ owner, dataDir }) => {
      const response = await rawRequest({ port: owner.port, method: 'GET', path: '/operations', host: 'devos-test.fly.dev' });
      expect(response.status).toBe(421);
      expect(response.text).toContain('not_local');
      expect(existsSync(join(dataDir, 'devos.sqlite'))).toBe(true);
    });
  });

  test.each(['0.0.0.0', '192.168.1.5'])('DEVOS_HOST=%s exits 2 and listens on nothing', async (host) => {
    const dataDir = mkdtempSync(join(tmpdir(), 'devos-test-'));
    folders.push(dataDir);
    const port = await freePort();
    const result = await runOwnerOnce({ DEVOS_DATA_DIR: dataDir, DEVOS_HOST: host, DEVOS_PORT: String(port) });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain(`devos: missing_auth: ${host}`);
    await expect(fetch(`http://127.0.0.1:${String(port)}/operations`)).rejects.toThrow();
  });
});

describe.each([
  ['http', '/operations/append_events'],
  ['mcp', '/mcp'],
] as const)('guards on the %s door (US5-4, FR-019)', (_door, path) => {
  const body = JSON.stringify({
    subject,
    version: 0,
    idempotencyKey: 'k-guard-1',
    events: [{ type: 'test_noted', data: { note: 'x' } }],
  });

  test.each(['https://example.com', 'null', 'http://localhost:3000'])('Origin %s is refused with 403', async (origin) => {
    await withOwner(async (doors) => {
      const { owner } = doors;
      const before = doors.snapshot();
      const response = await rawRequest({
        port: owner.port,
        method: 'POST',
        path,
        body,
        headers: { 'content-type': 'application/json', origin },
      });
      expect(response.status).toBe(403);
      expect(JSON.parse(response.text)).toEqual({ status: 'rejected', reason: 'invalid', field: 'origin', rule: 'not_allowed' });
      noCorsHeaders(response);
      expect(doors.snapshot()).toEqual(before);
      expect(doors.logLines()).toEqual([]);
    });
  });

  test('a text/plain POST (a cross-origin form) is refused with 415', async () => {
    await withOwner(async (doors) => {
      const { owner } = doors;
      const before = doors.snapshot();
      const response = await rawRequest({ port: owner.port, method: 'POST', path, body, headers: { 'content-type': 'text/plain' } });
      expect(response.status).toBe(415);
      noCorsHeaders(response);
      expect(doors.snapshot()).toEqual(before);
      expect(doors.logLines()).toEqual([]);
    });
  });

  test('a browser preflight is refused with 403, and an OPTIONS with no Origin gets 405', async () => {
    await withOwner(async ({ owner }) => {
      const preflight = await rawRequest({
        port: owner.port,
        method: 'OPTIONS',
        path,
        headers: { origin: 'https://example.com', 'access-control-request-method': 'POST' },
      });
      expect(preflight.status).toBe(403);
      noCorsHeaders(preflight);
      const plain = await rawRequest({ port: owner.port, method: 'OPTIONS', path });
      expect(plain.status).toBe(405);
      noCorsHeaders(plain);
    });
  });

  test('a foreign Host (DNS rebinding) is refused with 421 and nothing is stored', async () => {
    await withOwner(async (doors) => {
      const { owner } = doors;
      const before = doors.snapshot();
      const response = await rawRequest({
        port: owner.port,
        method: 'POST',
        path,
        body,
        host: `evil.example:${String(owner.port)}`,
        headers: { 'content-type': 'application/json' },
      });
      expect(response.status).toBe(421);
      noCorsHeaders(response);
      expect(doors.snapshot()).toEqual(before);
      expect(doors.logLines()).toEqual([]);
    });
  });
});
