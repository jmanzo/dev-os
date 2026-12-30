import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { pullLatest } from '../../../src/cli/pull-backup.ts';
import { authEnv, testGithubUserId, testPublicHost } from '../../support/auth.ts';
import { httpClient } from '../../support/doors.ts';
import { startFakeGithub } from '../../support/fake-github.ts';
import { killOwnerProcesses, startOwnerProcess } from '../../support/owner-process.ts';
import { exchange, signIn } from '../../support/sign-in.ts';
import type { Tokens } from '../../support/sign-in.ts';

const folders: string[] = [];

afterEach(() => {
  killOwnerProcesses();
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'devos-test-'));
  folders.push(dir);
  return dir;
}

const secrets = {
  signingKey: Buffer.from('distinctive-signing-key-for-the-scan-0001').toString('base64'),
  githubSecret: 'distinctive-github-secret-for-the-scan-0002',
  mac: 'distinctive-mac-token-for-the-scan-0003',
  n8n: 'distinctive-n8n-token-for-the-scan-0004',
};

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? filesUnder(join(dir, entry.name)) : [join(dir, entry.name)]));
}

describe('no secret reaches a log, a file or the database (FR-010, R6)', () => {
  test('a full run with known secrets leaves none of them, nor any issued token, anywhere', async () => {
    const github = await startFakeGithub({ userId: testGithubUserId, clientId: 'test-github-client-id', clientSecret: secrets.githubSecret });
    const dataDir = folder();
    const pulledDir = folder();
    try {
      const owner = await startOwnerProcess({
        dataDir,
        testTypes: true,
        env: {
          ...authEnv({ DEVOS_SIGNING_KEY: secrets.signingKey, DEVOS_GITHUB_CLIENT_SECRET: secrets.githubSecret }),
          DEVOS_TOKEN_MAC: secrets.mac,
          DEVOS_TOKEN_N8N: secrets.n8n,
          DEVOS_TEST_GITHUB_URL: github.baseUrl,
          DEVOS_TEST_THROW_MESSAGE: `failure quoting ${secrets.mac} and ${secrets.githubSecret}`,
        },
      });
      const doors = { as: (token: string | undefined) => httpClient(owner.port, { host: testPublicHost, ...(token === undefined ? {} : { token }) }) };

      const flow = await signIn(doors);
      const issued = JSON.parse((await exchange(doors, flow)).text) as Tokens;
      const session = await doors.as(issued.access_token).post('/mcp', JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'standup', arguments: {} } }), {
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2025-11-25',
      });
      expect(session.status).toBe(200);
      expect((await doors.as(secrets.mac).post('/operations/standup', '{}')).status).toBe(200);
      expect((await doors.as(secrets.n8n).post('/operations/standup', '{}')).status).toBe(200);
      expect((await doors.as(secrets.mac).post('/operations/append_events', JSON.stringify({ subject: { kind: 'engagement', id: 'eng-001' }, version: 0, idempotencyKey: 'k-scan-1', events: [{ type: 'test_noted', data: { note: 'scan' } }] }))).status).toBe(200);
      expect((await doors.as(secrets.mac).post('/backups', '{}')).status).toBe(200);
      const pulled = await pullLatest({ url: `http://127.0.0.1:${String(owner.port)}`, token: secrets.mac }, pulledDir);
      expect(pulled.status).toBe('pulled');
      expect((await doors.as('distinctive-wrong-token-0005').post('/operations/standup', '{}')).status).toBe(401);
      const failed = await doors.as(secrets.mac).post('/operations/test_throw', '{}');
      expect(failed.status).toBe(500);
      expect(failed.text).not.toContain(secrets.mac);
      expect(await owner.stop()).toBe(0);

      const forbidden = [...Object.values(secrets), issued.access_token, issued.refresh_token, flow.code ?? 'none', 'distinctive-wrong-token-0005'];
      const output = owner.output();
      expect(output).toContain('devos: failure: Error');
      for (const secret of forbidden) expect(output, 'process output').not.toContain(secret);
      const files = [...filesUnder(dataDir), ...filesUnder(pulledDir)];
      expect(files.some((file) => file.endsWith('devos.sqlite'))).toBe(true);
      expect(existsSync(join(dataDir, 'oauth-families.json'))).toBe(true);
      expect(existsSync(join(dataDir, 'pulls.json'))).toBe(true);
      for (const file of files) {
        const bytes = readFileSync(file);
        for (const secret of forbidden) expect(bytes.includes(secret), `${file} holds a secret`).toBe(false);
      }
    } finally {
      await github.stop();
    }
  });
});
