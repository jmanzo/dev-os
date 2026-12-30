import { describe, expect, test } from 'vitest';
import { readAutomationTokens } from '../../../src/server/auth/tokens.ts';
import type { AuthConfig } from '../../../src/server/config.ts';
import { guardRequest } from '../../../src/server/http.ts';
import type { GuardOptions } from '../../../src/server/http.ts';

const port = 4870;
const macToken = 'test-mac-token-made-up-0001';
const sessionToken = 'test-session-made-up';

const auth: AuthConfig = {
  publicUrl: 'https://devos-test.fly.dev',
  issuer: 'https://devos-test.fly.dev',
  resource: 'https://devos-test.fly.dev/mcp',
  signingKey: Buffer.alloc(32, 7),
  github: { clientId: 'id', clientSecret: 'secret', userId: '1001' },
  redirectUris: [],
};

const publicPaths = [
  '/.well-known/oauth-protected-resource/mcp',
  '/.well-known/oauth-authorization-server',
  '/oauth/register',
  '/oauth/token',
];
const browserPaths = ['/oauth/authorize', '/oauth/github/callback'];

const loopback: GuardOptions = { port, auth: null, publicPaths: [], browserPaths: [], tokens: [], verifySession: () => false };
const remote: GuardOptions = {
  port,
  auth,
  publicPaths,
  browserPaths,
  tokens: readAutomationTokens({ DEVOS_TOKEN_MAC: macToken }),
  verifySession: (value) => value === sessionToken,
};

function request(headers: Record<string, string | undefined>, method = 'POST', path = '/operations/append_events') {
  return { method, path, headers: { host: `127.0.0.1:${String(port)}`, 'content-type': 'application/json', ...headers } };
}

function remoteRequest(headers: Record<string, string | undefined>, method = 'POST', path = '/operations/standup') {
  return request({ host: 'devos-test.fly.dev', authorization: `Bearer ${macToken}`, ...headers }, method, path);
}

const challenge = 'Bearer resource_metadata="https://devos-test.fly.dev/.well-known/oauth-protected-resource/mcp", scope="devos"';

describe('loopback mode without auth: today’s behavior', () => {
  describe('Host', () => {
    test.each([`127.0.0.1:${String(port)}`, `localhost:${String(port)}`, `[::1]:${String(port)}`])('%s passes', (host) => {
      expect(guardRequest(request({ host }), loopback)).toEqual({ refusal: null, caller: null });
    });

    test.each(['evil.example:4870', '127.0.0.1:1', 'devos-test.fly.dev', undefined])('%s is refused with 421', (host) => {
      expect(guardRequest(request({ host }), loopback)).toEqual({
        refusal: { status: 421, result: { status: 'rejected', reason: 'invalid', field: 'host', rule: 'not_local' } },
      });
    });
  });

  describe('Origin', () => {
    test.each(['null', 'http://localhost:3000', ''])('Origin %j is refused with 403', (origin) => {
      expect(guardRequest(request({ origin }), loopback)).toEqual({
        refusal: { status: 403, result: { status: 'rejected', reason: 'invalid', field: 'origin', rule: 'not_allowed' } },
      });
    });

    test('an Origin on a GET is refused too', () => {
      expect(guardRequest(request({ origin: 'https://example.com' }, 'GET', '/operations'), loopback).refusal?.status).toBe(403);
    });
  });

  describe('Content-Type', () => {
    test.each(['text/plain', undefined])('a POST with %s is refused with 415', (contentType) => {
      expect(guardRequest(request({ 'content-type': contentType }), loopback)).toEqual({
        refusal: { status: 415, result: { status: 'rejected', reason: 'invalid', field: 'content_type', rule: 'not_json' } },
      });
    });

    test('the same on /mcp', () => {
      expect(guardRequest(request({ 'content-type': 'text/plain' }, 'POST', '/mcp'), loopback).refusal?.status).toBe(415);
    });

    test('application/json with a charset passes', () => {
      expect(guardRequest(request({ 'content-type': 'application/json; charset=utf-8' }), loopback).refusal).toBeNull();
    });

    test('a GET needs no Content-Type', () => {
      expect(guardRequest(request({ 'content-type': undefined }, 'GET', '/operations'), loopback).refusal).toBeNull();
    });
  });

  test('no Authorization is needed', () => {
    expect(guardRequest(request({}), loopback)).toEqual({ refusal: null, caller: null });
  });
});

describe('remote mode (spec 011, guard order)', () => {
  test('the Host must be the public URL’s host', () => {
    expect(guardRequest(remoteRequest({}), remote).refusal).toBeNull();
    expect(guardRequest(remoteRequest({ host: 'evil.example' }), remote)).toEqual({
      refusal: { status: 421, result: { status: 'rejected', reason: 'invalid', field: 'host', rule: 'not_allowed' } },
    });
    expect(guardRequest(remoteRequest({ host: undefined }), remote).refusal?.status).toBe(421);
  });

  test.each(browserPaths)('the browser route %s skips the Origin and credential checks', (path) => {
    const result = guardRequest(remoteRequest({ authorization: undefined, origin: 'https://claude.ai', 'content-type': undefined }, 'GET', path), remote);
    expect(result).toEqual({ refusal: null, caller: null });
  });

  test.each(publicPaths)('the public route %s skips the credential and Content-Type checks', (path) => {
    const method = path === '/oauth/register' || path === '/oauth/token' ? 'POST' : 'GET';
    const result = guardRequest(remoteRequest({ authorization: undefined, 'content-type': 'application/x-www-form-urlencoded' }, method, path), remote);
    expect(result).toEqual({ refusal: null, caller: null });
  });

  test.each(publicPaths)('an Origin on the public route %s gives 403 (FR-011)', (path) => {
    const method = path === '/oauth/register' || path === '/oauth/token' ? 'POST' : 'GET';
    expect(guardRequest(remoteRequest({ authorization: undefined, origin: 'https://claude.ai' }, method, path), remote)).toEqual({
      refusal: { status: 403, result: { status: 'rejected', reason: 'invalid', field: 'origin', rule: 'not_allowed' } },
    });
  });

  test('a public route still checks the Host', () => {
    expect(guardRequest(remoteRequest({ host: 'evil.example' }, 'GET', '/oauth/authorize'), remote).refusal?.status).toBe(421);
  });

  test.each([
    ['POST', '/mcp'],
    ['POST', '/operations/standup'],
    ['GET', '/backups/latest'],
    ['GET', '/status'],
  ])('an Origin on %s %s gives 403, even with a valid token', (method, path) => {
    expect(guardRequest(remoteRequest({ origin: 'https://claude.ai' }, method, path), remote).refusal?.status).toBe(403);
  });

  test.each([
    ['no Authorization', undefined],
    ['a malformed one', 'Basic abc'],
    ['an empty bearer', 'Bearer '],
    ['an unknown token', 'Bearer test-unknown-token-made-up'],
  ])('%s gives 401 with WWW-Authenticate', (_label, authorization) => {
    expect(guardRequest(remoteRequest({ authorization }), remote)).toEqual({
      refusal: {
        status: 401,
        headers: { 'www-authenticate': challenge },
        result: { status: 'rejected', reason: 'invalid', field: 'authorization', rule: 'unauthenticated' },
      },
    });
  });

  test('a known automation token passes with caller token:mac', () => {
    expect(guardRequest(remoteRequest({}), remote)).toEqual({ refusal: null, caller: { caller: 'token:mac', kind: 'token' } });
  });

  test('a valid session passes with caller owner', () => {
    expect(guardRequest(remoteRequest({ authorization: `Bearer ${sessionToken}` }, 'POST', '/mcp'), remote)).toEqual({
      refusal: null,
      caller: { caller: 'owner', kind: 'session' },
    });
  });

  test('credentials come before the content type', () => {
    expect(guardRequest(remoteRequest({ authorization: undefined, 'content-type': 'text/plain' }), remote).refusal?.status).toBe(401);
    expect(guardRequest(remoteRequest({ 'content-type': 'text/plain' }), remote).refusal?.status).toBe(415);
  });

  test('a loopback Host with the listening port is accepted, and still needs credentials', () => {
    expect(guardRequest(remoteRequest({ host: `127.0.0.1:${String(port)}` }), remote).refusal).toBeNull();
    expect(guardRequest(remoteRequest({ host: `127.0.0.1:${String(port)}`, authorization: undefined }), remote).refusal?.status).toBe(401);
  });
});
