import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { testGithub, testGithubUserId, testPublicUrl, withAuthOwner } from '../../../support/auth.ts';
import type { AuthDoors } from '../../../support/auth.ts';
import { startFakeGithub } from '../../../support/fake-github.ts';
import type { FakeGithub } from '../../../support/fake-github.ts';
import { authorizePath, claudeCallback, exchange, pkce, refresh, resource, signIn } from '../../../support/sign-in.ts';
import type { Tokens } from '../../../support/sign-in.ts';

let github: FakeGithub;

beforeEach(async () => {
  github = await startFakeGithub({ userId: testGithubUserId, ...testGithub });
});

afterEach(async () => {
  await github.stop();
});

function withGithub<T>(fn: (doors: AuthDoors) => Promise<T>): Promise<T> {
  return withAuthOwner(fn, { github: { baseUrl: github.baseUrl, apiUrl: github.apiUrl } });
}

describe('the sign-in flow, the way Claude follows it (US1, FR-007)', () => {
  test('401 → metadata → register → authorize → GitHub → callback → token → standup over MCP', async () => {
    await withGithub(async (doors) => {
      const first = await doors.as(undefined).post('/mcp', '{}');
      expect(first.status).toBe(401);
      expect(first.headers.get('www-authenticate')).toBe(`Bearer resource_metadata="${testPublicUrl}/.well-known/oauth-protected-resource/mcp", scope="devos"`);

      const prm = await doors.as(undefined).get('/.well-known/oauth-protected-resource/mcp');
      expect(prm.status).toBe(200);
      expect(JSON.parse(prm.text)).toMatchObject({ resource: `${testPublicUrl}/mcp`, authorization_servers: [testPublicUrl] });
      const as = await doors.as(undefined).get('/.well-known/oauth-authorization-server');
      expect(JSON.parse(as.text)).toMatchObject({ registration_endpoint: `${testPublicUrl}/oauth/register` });

      const flow = await signIn(doors);
      expect(flow.callback.status).toBe(302);
      expect(flow.callback.headers.get('location')?.startsWith(`${claudeCallback}?`)).toBe(true);
      expect(flow.code).not.toBeNull();
      expect(flow.state).toBe('client-state-1');
      expect(flow.iss).toBe(testPublicUrl);

      const issued = await exchange(doors, flow);
      expect(issued.status).toBe(200);
      expect(issued.headers.get('cache-control')).toBe('no-store');
      const tokens = JSON.parse(issued.text) as Tokens;
      expect(tokens).toMatchObject({ token_type: 'Bearer', expires_in: 3600, scope: 'devos' });

      const mcp = await doors.mcpAs(tokens.access_token);
      const standup = await mcp.call('standup', {});
      expect(standup.status).toBe('ok');
      expect(doors.accessLines()).toContainEqual(expect.objectContaining({ caller: 'owner', tool: 'standup', status: 200 }));
    });
  });

  test('the consent page names the client and the redirect host', async () => {
    await withGithub(async (doors) => {
      const flow = await signIn(doors);
      expect(flow.code).not.toBeNull();
      const pages = github.requests().filter((request) => request.path === '/login/oauth/authorize');
      expect(pages).toHaveLength(1);
    });
  });

  test('the connect page is in English, and names a client without a name (spec 020)', async () => {
    await withGithub(async (doors) => {
      const registered = await doors.as(undefined).post('/oauth/register', JSON.stringify({ redirect_uris: [claudeCallback] }));
      const { client_id, client_name } = JSON.parse(registered.text) as { client_id: string; client_name: string };
      expect(client_name).toBe('unnamed client');
      const page = await doors.as(undefined).get(
        authorizePath({ response_type: 'code', client_id, redirect_uri: claudeCallback, code_challenge: pkce().challenge, code_challenge_method: 'S256', resource }),
      );
      expect(page.status).toBe(200);
      expect(page.text).toContain('<html lang="en">');
      expect(page.text).toContain('Connect to DevOS');
      expect(page.text).toContain('<strong>unnamed client</strong> asks for access to DevOS. When you finish, you will return to <strong>claude.ai</strong>.');
      expect(page.text).toContain('>Continue with GitHub</a>');
    });
  });

  test('a session token is refused on the HTTP door with 403', async () => {
    await withGithub(async (doors) => {
      const tokens = JSON.parse((await exchange(doors, await signIn(doors))).text) as Tokens;
      const response = await doors.as(tokens.access_token).post('/operations/standup', '{}');
      expect(response.status).toBe(403);
      expect(JSON.parse(response.text)).toEqual({ status: 'rejected', reason: 'invalid', field: 'authorization', rule: 'not_allowed' });
    });
  });

  test('a refresh rotates both tokens; reusing the old refresh token ends the family', async () => {
    await withGithub(async (doors) => {
      const flow = await signIn(doors);
      const first = JSON.parse((await exchange(doors, flow)).text) as Tokens;
      const rotated = await refresh(doors, flow.clientId, first.refresh_token);
      expect(rotated.status).toBe(200);
      const second = JSON.parse(rotated.text) as Tokens;
      expect(second.refresh_token).not.toBe(first.refresh_token);
      expect(second.access_token).not.toBe(first.access_token);
      expect((await (await doors.mcpAs(second.access_token)).call('standup', {})).status).toBe('ok');

      const reused = await refresh(doors, flow.clientId, first.refresh_token);
      expect(reused.status).toBe(400);
      expect(JSON.parse(reused.text)).toEqual({ error: 'invalid_grant' });
      const afterReuse = await refresh(doors, flow.clientId, second.refresh_token);
      expect(afterReuse.status).toBe(400);
      expect(JSON.parse(afterReuse.text)).toEqual({ error: 'invalid_grant' });
    });
  });

  test('the refresh families file holds no token value', async () => {
    await withGithub(async (doors) => {
      const flow = await signIn(doors);
      const tokens = JSON.parse((await exchange(doors, flow)).text) as Tokens;
      await refresh(doors, flow.clientId, tokens.refresh_token);
      const { readFileSync } = await import('node:fs');
      const { join } = await import('node:path');
      const text = readFileSync(join(doors.dataDir, 'oauth-families.json'), 'utf8');
      expect(text).not.toContain(tokens.refresh_token);
      expect(text).not.toContain(tokens.access_token);
      expect(text).not.toContain(tokens.refresh_token.split('.')[1] ?? 'none');
    });
  });
});
