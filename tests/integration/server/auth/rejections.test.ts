import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { sign } from '../../../../src/server/auth/signing.ts';
import { authEnv, testGithub, testGithubUserId, testPublicUrl, withAuthOwner } from '../../../support/auth.ts';
import type { AuthDoors } from '../../../support/auth.ts';
import { settableClock } from '../../../support/clock.ts';
import type { SettableClock } from '../../../support/clock.ts';
import { startFakeGithub } from '../../../support/fake-github.ts';
import type { FakeGithub } from '../../../support/fake-github.ts';
import { authorizePath, claudeCallback, exchange, githubLinkOf, mcpCall, mcpHeaders, pathOf, pkce, register, resource, signIn } from '../../../support/sign-in.ts';
import type { Tokens } from '../../../support/sign-in.ts';

let github: FakeGithub;
let clock: SettableClock;

beforeEach(async () => {
  github = await startFakeGithub({ userId: testGithubUserId, ...testGithub });
  clock = settableClock('2026-12-09T15:00:00.000Z');
});

afterEach(async () => {
  await github.stop();
});

function withGithub<T>(fn: (doors: AuthDoors) => Promise<T>, env: Record<string, string> = {}): Promise<T> {
  return withAuthOwner(fn, { github: { baseUrl: github.baseUrl, apiUrl: github.apiUrl }, now: clock.now, env });
}

const write = mcpCall('append_events', {
  subject: { kind: 'engagement', id: 'eng-001' },
  version: 0,
  idempotencyKey: 'k-reject-1',
  events: [{ type: 'test_noted', data: { note: 'should not be stored' } }],
});

async function refusedWrite(doors: AuthDoors, token: string | undefined, headers: Record<string, string> = {}): Promise<number> {
  const before = doors.snapshot();
  const mcp = await doors.as(token).post('/mcp', write, { ...mcpHeaders, ...headers });
  const http = await doors.as(token).post('/operations/append_events', JSON.stringify((JSON.parse(write) as { params: { arguments: unknown } }).params.arguments), headers);
  expect(doors.snapshot()).toEqual(before);
  expect([401, 403]).toContain(http.status);
  return mcp.status;
}

async function sessionOf(doors: AuthDoors): Promise<Tokens> {
  return JSON.parse((await exchange(doors, await signIn(doors))).text) as Tokens;
}

describe('the rejection set (SC-002, FR-006): refused, and nothing stored', () => {
  test('no credentials', async () => {
    await withGithub(async (doors) => {
      expect(await refusedWrite(doors, undefined)).toBe(401);
    });
  });

  test('a token signed with another key', async () => {
    await withGithub(async (doors) => {
      const forged = sign(Buffer.alloc(32, 0x11), 'access', { c: 'x', aud: resource }, 3600, clock.now());
      expect(await refusedWrite(doors, forged)).toBe(401);
    });
  });

  test('an expired access token (clock advanced 1 h)', async () => {
    await withGithub(async (doors) => {
      const tokens = await sessionOf(doors);
      expect((await doors.as(tokens.access_token).post('/mcp', mcpCall('standup', {}), mcpHeaders)).status).toBe(200);
      clock.advance(3600 * 1000);
      expect(await refusedWrite(doors, tokens.access_token)).toBe(401);
    });
  });

  test('a token whose audience is another resource', async () => {
    await withGithub(async (doors) => {
      const tokens = await sessionOf(doors);
      const [body = ''] = tokens.access_token.split('.');
      const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { p: { c: string } };
      const key = Buffer.from(authEnv().DEVOS_SIGNING_KEY ?? '', 'base64');
      const other = sign(key, 'access', { c: payload.p.c, aud: 'https://other.example/mcp' }, 3600, clock.now());
      expect(await refusedWrite(doors, other)).toBe(401);
    });
  });

  test('the invalid-request pages are in English (spec 020)', async () => {
    await withGithub(async (doors) => {
      const client = await doors.as(undefined).get(authorizePath({ response_type: 'code', client_id: 'unknown', redirect_uri: claudeCallback }));
      expect(client.status).toBe(400);
      expect(client.text).toContain('<html lang="en">');
      expect(client.text).toContain('<h1 style="font-size: 1.4rem">Invalid request</h1><p>The client or its return address is not valid. No session was started.</p>');
      const callback = await doors.as(undefined).get('/oauth/github/callback?state=expired&code=x');
      expect(callback.status).toBe(400);
      expect(callback.text).toContain('<html lang="en">');
      expect(callback.text).toContain('The request expired or is not valid. Connect again from your client.');
    });
  });

  test('another GitHub account ends on the access-denied page, with no code issued', async () => {
    await withGithub(async (doors) => {
      github.setUser(2002);
      const flow = await signIn(doors);
      expect(flow.callback.status).toBe(403);
      expect(flow.callback.headers.get('location')).toBeNull();
      expect(flow.callback.text).toContain('<html lang="en">');
      expect(flow.callback.text).toContain('Access denied');
      expect(flow.callback.text).toContain('This GitHub account has no access to DevOS. No session was issued.');
      expect(flow.code).toBeNull();
    });
  });

  test('an authorization code used twice', async () => {
    await withGithub(async (doors) => {
      const flow = await signIn(doors);
      expect((await exchange(doors, flow)).status).toBe(200);
      const again = await exchange(doors, flow);
      expect(again.status).toBe(400);
      expect(JSON.parse(again.text)).toEqual({ error: 'invalid_grant' });
    });
  });

  test('a wrong code_verifier', async () => {
    await withGithub(async (doors) => {
      const flow = await signIn(doors);
      const wrong = await exchange(doors, flow, { code_verifier: pkce().verifier });
      expect(wrong.status).toBe(400);
      expect(JSON.parse(wrong.text)).toEqual({ error: 'invalid_grant' });
    });
  });

  test.each([
    ['missing', undefined],
    ['different', 'https://other.example/mcp'],
  ])('resource %s at authorize redirects with invalid_request, and at the token endpoint is refused', async (_label, value) => {
    await withGithub(async (doors) => {
      const { client_id: clientId } = JSON.parse((await register(doors)).text) as { client_id: string };
      const query: Record<string, string> = {
        response_type: 'code',
        client_id: clientId,
        redirect_uri: claudeCallback,
        code_challenge: pkce().challenge,
        code_challenge_method: 'S256',
        state: 's1',
      };
      if (value !== undefined) query.resource = value;
      const page = await doors.as(undefined).get(authorizePath(query));
      expect(page.status).toBe(302);
      const location = new URL(page.headers.get('location') ?? '');
      expect(`${location.origin}${location.pathname}`).toBe(claudeCallback);
      expect(location.searchParams.get('error')).toBe('invalid_request');
      expect(location.searchParams.get('iss')).toBe(testPublicUrl);
      expect(location.searchParams.get('state')).toBe('s1');
      expect(location.searchParams.get('code')).toBeNull();

      const flow = await signIn(doors);
      const overrides: Record<string, string> = value === undefined ? { resource: '' } : { resource: value };
      const refused = await exchange(doors, flow, overrides);
      expect(refused.status).toBe(400);
    });
  });

  test('a redirect URI not on the allowlist, at register and at authorize', async () => {
    await withGithub(async (doors) => {
      const registered = await register(doors, ['https://evil.example/callback']);
      expect(registered.status).toBe(400);
      expect(JSON.parse(registered.text)).toEqual({ error: 'invalid_redirect_uri' });

      const { client_id: clientId } = JSON.parse((await register(doors)).text) as { client_id: string };
      const page = await doors.as(undefined).get(
        authorizePath({
          response_type: 'code',
          client_id: clientId,
          redirect_uri: 'https://evil.example/callback',
          code_challenge: pkce().challenge,
          code_challenge_method: 'S256',
          resource,
        }),
      );
      expect(page.status).toBe(400);
      expect(page.headers.get('location')).toBeNull();
      expect(page.text).not.toContain('evil.example');
      expect(() => githubLinkOf(page.text)).toThrow();
    });
  });

  test('a forged client ID at authorize gets an error page and no redirect', async () => {
    await withGithub(async (doors) => {
      const forged = sign(Buffer.alloc(32, 0x11), 'client', { n: 'x', r: [claudeCallback] }, null, clock.now());
      const page = await doors.as(undefined).get(
        authorizePath({ response_type: 'code', client_id: forged, redirect_uri: claudeCallback, code_challenge: pkce().challenge, code_challenge_method: 'S256', resource }),
      );
      expect(page.status).toBe(400);
      expect(page.headers.get('location')).toBeNull();
    });
  });

  test('a callback with a forged state issues nothing', async () => {
    await withGithub(async (doors) => {
      const forged = sign(Buffer.alloc(32, 0x11), 'request', {}, 600, clock.now());
      const page = await doors.as(undefined).get(`/oauth/github/callback?code=x&state=${encodeURIComponent(forged)}`);
      expect(page.status).toBe(400);
      expect(page.headers.get('location')).toBeNull();
    });
  });

  test('an Origin header on /mcp, with a valid token', async () => {
    await withGithub(async (doors) => {
      const tokens = await sessionOf(doors);
      expect(await refusedWrite(doors, tokens.access_token, { origin: 'https://claude.ai' })).toBe(403);
    });
  });

  test('every session ends when DEVOS_SIGNING_KEY changes', async () => {
    const tokens = await withGithub((doors) => sessionOf(doors));
    const flowClient = JSON.parse(Buffer.from(tokens.access_token.split('.')[0] ?? '', 'base64url').toString('utf8')) as { p: { c: string } };
    await withGithub(
      async (doors) => {
        expect(await refusedWrite(doors, tokens.access_token)).toBe(401);
        const refreshed = await doors.as(undefined).post(
          '/oauth/token',
          new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: flowClient.p.c, resource }).toString(),
          { 'content-type': 'application/x-www-form-urlencoded' },
        );
        expect(refreshed.status).toBe(400);
      },
      { DEVOS_SIGNING_KEY: Buffer.alloc(32, 0x33).toString('base64') },
    );
  });

  test('the GitHub link of a sign-in carries a PKCE challenge and no scope', async () => {
    await withGithub(async (doors) => {
      const { client_id: clientId } = JSON.parse((await register(doors)).text) as { client_id: string };
      const page = await doors.as(undefined).get(
        authorizePath({ response_type: 'code', client_id: clientId, redirect_uri: claudeCallback, code_challenge: pkce().challenge, code_challenge_method: 'S256', resource }),
      );
      const link = new URL(githubLinkOf(page.text));
      expect(link.searchParams.get('code_challenge_method')).toBe('S256');
      expect(link.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(link.searchParams.get('scope')).toBeNull();
      expect(link.searchParams.get('redirect_uri')).toBe(`${testPublicUrl}/oauth/github/callback`);
      expect(pathOf(link.toString()).startsWith('/login/oauth/authorize?')).toBe(true);
    });
  });
});
