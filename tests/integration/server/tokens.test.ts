import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { authEnv, testPublicHost, testTokens } from '../../support/auth.ts';
import { httpClient } from '../../support/doors.ts';
import { killOwnerProcesses, startOwnerProcess } from '../../support/owner-process.ts';

const folders: string[] = [];

afterEach(() => {
  killOwnerProcesses();
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function standupStatus(port: number, token: string): Promise<number> {
  return (await httpClient(port, { host: testPublicHost, token }).post('/operations/standup', '{}')).status;
}

describe('automation tokens (US4, FR-009)', () => {
  test('both tokens reach the doors; after restarting without one, it gets 401 and the other still works', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'devos-test-'));
    folders.push(dataDir);
    const both = await startOwnerProcess({ dataDir, env: { ...authEnv(), DEVOS_TOKEN_MAC: testTokens.mac, DEVOS_TOKEN_N8N: testTokens.n8n } });
    expect(await standupStatus(both.port, testTokens.mac)).toBe(200);
    expect(await standupStatus(both.port, testTokens.n8n)).toBe(200);
    expect(await both.stop()).toBe(0);

    const revoked = await startOwnerProcess({ dataDir, env: { ...authEnv(), DEVOS_TOKEN_MAC: testTokens.mac } });
    expect(await standupStatus(revoked.port, testTokens.n8n)).toBe(401);
    expect(await standupStatus(revoked.port, testTokens.mac)).toBe(200);
  });
});
