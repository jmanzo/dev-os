import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { shippedEventTypes } from '../../../src/core/events/index.ts';
import { runRelease } from '../../../tooling/release.ts';
import { testTokens, withAuthOwner } from '../../support/auth.ts';
import type { AuthDoors } from '../../support/auth.ts';

const ownTemp = mkdtempSync(join(tmpdir(), 'devos-test-'));
const sharedTemp = process.env.TMPDIR;
const folders: string[] = [];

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

const head = 'abc123def456';
const git = (args: readonly string[]): Promise<string> =>
  Promise.resolve(({ 'rev-parse --abbrev-ref HEAD': 'main', 'status --porcelain': '', 'rev-parse HEAD': head, 'rev-parse origin/main': head } as Record<string, string>)[args.join(' ')] ?? '');

async function release(doors: AuthDoors, args: string[] = []): Promise<{ code: number; out: string; flyCalls: string[][] }> {
  const pulled = mkdtempSync(join(ownTemp, 'pulled-'));
  folders.push(pulled);
  const flyCalls: string[][] = [];
  const lines: string[] = [];
  const capture = (line: unknown): void => { lines.push(String(line)); };
  vi.spyOn(console, 'log').mockImplementation(capture);
  vi.spyOn(console, 'error').mockImplementation(capture);
  try {
    const code = await runRelease(args, {
      git,
      fly: (flyArgs) => {
        flyCalls.push([...flyArgs]);
        return Promise.resolve(0);
      },
      env: { DEVOS_SERVER_URL: `http://127.0.0.1:${String(doors.owner.port)}`, DEVOS_KEYCHAIN_ITEM: 'devos-test', DEVOS_BACKUP_DIR: pulled, HOME: ownTemp },
      readSecret: () => Promise.resolve(testTokens.mac),
      wait: () => Promise.resolve(),
    });
    return { code, out: lines.join('\n'), flyCalls };
  } finally {
    vi.restoreAllMocks();
  }
}

const options = { registry: shippedEventTypes, domain: undefined };

describe('pnpm release (US5)', () => {
  test('runs the six steps in order and deploys with the commit', async () => {
    await withAuthOwner(async (doors) => {
      const run = await release(doors);
      expect(run.code, run.out).toBe(0);
      const starts = [...run.out.matchAll(/^\[(\d)\/6\] /gm)].map((match) => match[1]);
      expect(starts).toEqual(['1', '1', '2', '2', '3', '3', '4', '4', '5', '5', '6', '6']);
      expect(run.flyCalls).toEqual([['deploy', '--build-arg', `DEVOS_COMMIT=${head}`]]);
    }, { ...options, commit: head });
  });

  test('a failing drill means fly is never called', async () => {
    const skills = join(mkdtempSync(join(ownTemp, 'skills-')), 'skills');
    cpSync(new URL('../../../skills', import.meta.url), skills, { recursive: true });
    writeFileSync(join(skills, 'standup.md'), '# Standup\n\nChanged for this test.\n');
    await withAuthOwner(async (doors) => {
      const run = await release(doors);
      expect(run.code).toBe(1);
      expect(run.flyCalls).toEqual([]);
      expect(run.out).toContain('[4/6]');
      expect(run.out).not.toContain('[5/6]');
    }, { ...options, commit: head, skillsDir: skills });
  });

  test('--reads-changed lets the same reads difference through', async () => {
    const skills = join(mkdtempSync(join(ownTemp, 'skills-')), 'skills');
    cpSync(new URL('../../../skills', import.meta.url), skills, { recursive: true });
    writeFileSync(join(skills, 'standup.md'), '# Standup\n\nChanged for this test.\n');
    await withAuthOwner(async (doors) => {
      const run = await release(doors, ['--reads-changed']);
      expect(run.code, run.out).toBe(0);
      expect(run.flyCalls).toHaveLength(1);
    }, { ...options, commit: head, skillsDir: skills });
  });

  test('a /status commit that differs after deploy prints the rollback and exits 1', async () => {
    await withAuthOwner(async (doors) => {
      const run = await release(doors);
      expect(run.code).toBe(1);
      expect(run.flyCalls).toHaveLength(1);
      expect(run.out).toContain('Rollback');
      expect(run.out).toContain('fly releases --image');
    }, { ...options, commit: 'old-commit' });
  });

  test('a checkout that is not main stops before any step', async () => {
    await withAuthOwner(async (doors) => {
      const before = doors.accessLines().length;
      const flyCalls: string[][] = [];
      vi.spyOn(console, 'log').mockImplementation(() => undefined);
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const code = await runRelease([], {
        git: (args) => Promise.resolve(args.join(' ') === 'rev-parse --abbrev-ref HEAD' ? 'feature' : ''),
        fly: (flyArgs) => {
          flyCalls.push([...flyArgs]);
          return Promise.resolve(0);
        },
        env: { DEVOS_SERVER_URL: `http://127.0.0.1:${String(doors.owner.port)}`, DEVOS_KEYCHAIN_ITEM: 'devos-test' },
        readSecret: () => Promise.resolve(testTokens.mac),
        wait: () => Promise.resolve(),
      });
      expect(code).toBe(1);
      expect(flyCalls).toEqual([]);
      expect(doors.accessLines().length).toBe(before);
    }, options);
  });
});
