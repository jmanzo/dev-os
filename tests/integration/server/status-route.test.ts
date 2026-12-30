import { describe, expect, test } from 'vitest';
import { testGithub, testGithubUserId, withAuthOwner } from '../../support/auth.ts';
import { startFakeGithub } from '../../support/fake-github.ts';
import { exchange, signIn } from '../../support/sign-in.ts';
import type { Tokens } from '../../support/sign-in.ts';

const note = (key: string) => JSON.stringify({ subject: { kind: 'engagement', id: 'eng-001' }, version: 0, idempotencyKey: key, events: [{ type: 'test_noted', data: { note: 'x' } }] });

describe('GET /status (R11, FR-026)', () => {
  test('returns the event count, last sequence, applied migrations and commit', async () => {
    await withAuthOwner(
      async (doors) => {
        await doors.http.post('/operations/append_events', note('k-st-1'));
        const response = await doors.http.get('/status');
        expect(response.status).toBe(200);
        const body = JSON.parse(response.text) as { events: number; lastSequence: number; migrations: string[]; commit: string | null };
        const counted = doors.owner.database.prepare<[], { n: number; s: number }>('SELECT count(*) AS n, COALESCE(MAX(sequence), 0) AS s FROM event').get();
        expect(body.events).toBe(counted?.n);
        expect(body.lastSequence).toBe(counted?.s);
        expect(body.events).toBeGreaterThan(0);
        expect(body.migrations[0]).toBe('0001_empty');
        expect(body.migrations.at(-1)).toBe('0009_release_check');
        expect(body.commit).toBe('abc123');
      },
      { commit: 'abc123' },
    );
  });

  test('commit is null when none was built in', async () => {
    await withAuthOwner(async (doors) => {
      expect((JSON.parse((await doors.http.get('/status')).text) as { commit: unknown }).commit).toBeNull();
    }, { commit: null });
  });

  test("without a token it gets 401, and with The owner's session 403", async () => {
    const github = await startFakeGithub({ userId: testGithubUserId, ...testGithub });
    try {
      await withAuthOwner(
        async (doors) => {
          expect((await doors.as(undefined).get('/status')).status).toBe(401);
          const tokens = JSON.parse((await exchange(doors, await signIn(doors))).text) as Tokens;
          expect((await doors.as(tokens.access_token).get('/status')).status).toBe(403);
        },
        { github: { baseUrl: github.baseUrl, apiUrl: github.apiUrl } },
      );
    } finally {
      await github.stop();
    }
  });
});
