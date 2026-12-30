import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { main } from '../../../src/cli/main.ts';
import { shippedEventTypes } from '../../../src/core/events/index.ts';
import { testTokens, withAuthOwner } from '../../support/auth.ts';
import type { AuthDoors } from '../../support/auth.ts';

const folders: string[] = [];
const ownTemp = mkdtempSync(join(tmpdir(), 'devos-test-'));
const sharedTemp = process.env.TMPDIR;

beforeAll(() => {
  process.env.TMPDIR = ownTemp;
});

afterAll(() => {
  if (sharedTemp === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = sharedTemp;
  rmSync(ownTemp, { recursive: true, force: true });
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function drill(doors: AuthDoors, backup: string, extra: string[] = []): Promise<{ code: number; out: string }> {
  const lines: string[] = [];
  const capture = (line: unknown): void => { lines.push(String(line)); };
  vi.spyOn(console, 'log').mockImplementation(capture);
  vi.spyOn(console, 'error').mockImplementation(capture);
  try {
    const code = await main(['drill', backup, ...extra], { DEVOS_SERVER_URL: `http://127.0.0.1:${String(doors.owner.port)}`, DEVOS_KEYCHAIN_ITEM: 'devos-test' }, { readSecret: () => Promise.resolve(testTokens.mac) });
    return { code, out: lines.join('\n') };
  } finally {
    vi.restoreAllMocks();
  }
}

async function takeBackup(doors: AuthDoors): Promise<string> {
  const taken = JSON.parse((await doors.http.post('/backups', '{}')).text) as { name: string };
  return join(doors.backupDir, taken.name);
}

const options = { registry: shippedEventTypes, domain: undefined };

describe('devos drill against an authenticated server (R11)', () => {
  test('a fresh backup prints count and sequence for both sides and passes', async () => {
    await withAuthOwner(async (doors) => {
      await doors.http.call('append_events', { subject: { kind: 'organization' }, version: 0, idempotencyKey: 'k-dr-1', events: [{ type: 'organization_created', data: { name: 'Drill Example Co' } }] });
      const backup = await takeBackup(doors);
      const result = await drill(doors, backup);
      expect(result.out).toMatch(/server: events: 1 · last sequence: 1/);
      expect(result.out).toMatch(/backup: events: 1 · last sequence: 1/);
      expect(result.code).toBe(0);
    }, options);
  });

  test('after one more write on the server, the data check fails', async () => {
    await withAuthOwner(async (doors) => {
      await doors.http.call('append_events', { subject: { kind: 'organization' }, version: 0, idempotencyKey: 'k-dr-2', events: [{ type: 'organization_created', data: { name: 'Drill Example Co' } }] });
      const backup = await takeBackup(doors);
      await doors.http.call('append_events', { subject: { kind: 'organization' }, version: 0, idempotencyKey: 'k-dr-3', events: [{ type: 'organization_created', data: { name: 'Other Example Co' } }] });
      const result = await drill(doors, backup);
      expect(result.out).toMatch(/server: events: 2 · last sequence: 2/);
      expect(result.out).toMatch(/backup: events: 1 · last sequence: 1/);
      expect(result.code).toBe(1);
    }, options);
  });

  test('a reads-only difference fails without --reads-changed and passes with it', async () => {
    const skills = join(mkdtempSync(join(tmpdir(), 'devos-test-')), 'skills');
    folders.push(skills);
    cpSync(new URL('../../../skills', import.meta.url), skills, { recursive: true });
    writeFileSync(join(skills, 'standup.md'), '# Standup\n\nA changed procedure for this test.\n');
    await withAuthOwner(async (doors) => {
      const backup = await takeBackup(doors);
      const strict = await drill(doors, backup);
      expect(strict.code).toBe(1);
      expect(strict.out).toContain('procedure');
      const relaxed = await drill(doors, backup, ['--reads-changed']);
      expect(relaxed.out).toContain('expected differences');
      expect(relaxed.code).toBe(0);
    }, { ...options, skillsDir: skills });
  });

  test('a backup that does not open as a server fails the data check', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'devos-test-'));
    folders.push(dir);
    const broken = join(dir, 'broken.sqlite');
    writeFileSync(broken, 'not a database');
    await withAuthOwner(async (doors) => {
      expect((await drill(doors, broken)).code).toBe(1);
    }, options);
  });
});
