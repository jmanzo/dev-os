import { createHmac } from 'node:crypto';
import type { AuthConfig } from '../config.ts';
import { jsonResponse } from '../http.ts';
import type { Route, RouteResponse } from '../http.ts';
import type { Families } from './families.ts';
import { githubAuthorizeUrl, githubUser } from './github.ts';
import type { GithubApp, GithubEndpoints } from './github.ts';
import { authorizationServerMetadata, protectedResourceMetadata } from './metadata.ts';
import { allowedRedirect } from './redirects.ts';
import { randomId, s256, sign, verify } from './signing.ts';

export const accessSeconds = 3600;
const refreshSeconds = 30 * 24 * 3600;
const codeSeconds = 300;
const requestSeconds = 600;

type Client = { n: string; r: string[] };
type Request = { c: string; r: string; ch: string; s: string | null; k: string };
type Code = { c: string; r: string; ch: string; res: string; j: string };
type Refresh = { c: string; aud: string; f: string; n: number };
export type Access = { c: string; aud: string; j: string };

export type OAuthOptions = {
  auth: AuthConfig;
  families: Families;
  now: () => Date;
  github: GithubEndpoints;
};

const challengeShape = /^[A-Za-z0-9_-]{43,128}$/;

function escape(text: string): string {
  const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return text.replace(/[&<>"']/g, (char) => entities[char] ?? char);
}

function page(status: number, title: string, body: string): RouteResponse {
  return {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'", 'referrer-policy': 'no-referrer' },
    body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(title)}</title></head><body style="font-family: system-ui, sans-serif; max-width: 32rem; margin: 3rem auto; padding: 0 1rem; line-height: 1.5"><h1 style="font-size: 1.4rem">${escape(title)}</h1>${body}</body></html>`,
  };
}

function redirect(location: string): RouteResponse {
  return { status: 302, headers: { location, 'cache-control': 'no-store' }, body: '' };
}

function oauthError(status: number, error: string): RouteResponse {
  return { status, headers: { 'cache-control': 'no-store' }, body: JSON.stringify({ error }) };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asClient(value: unknown): Client | null {
  if (!isObject(value) || typeof value.n !== 'string' || !Array.isArray(value.r) || !value.r.every((uri) => typeof uri === 'string')) return null;
  return { n: value.n, r: value.r };
}

function asRecord<T extends object>(value: unknown, keys: readonly (keyof T & string)[]): T | null {
  if (!isObject(value)) return null;
  return keys.every((key) => key in value) ? (value as T) : null;
}

export function oauthRoutes(options: OAuthOptions): Route[] {
  const { auth, families, now } = options;
  const key = auth.signingKey;
  const used = new Map<string, number>();
  const app: GithubApp = {
    ...options.github,
    clientId: auth.github.clientId,
    clientSecret: auth.github.clientSecret,
    callbackUrl: `${auth.issuer}/oauth/github/callback`,
  };

  function githubVerifier(nonce: string): string {
    return createHmac('sha256', key).update(`github-verifier:${nonce}`).digest('base64url');
  }

  function clientOf(clientId: string): Client | null {
    return asClient(verify(key, 'client', clientId, now()));
  }

  function back(uri: string, values: Record<string, string | null>): string {
    const url = new URL(uri);
    for (const [name, value] of Object.entries(values)) if (value !== null) url.searchParams.set(name, value);
    url.searchParams.set('iss', auth.issuer);
    return url.toString();
  }

  function issue(clientId: string, family: string, counter: number): RouteResponse {
    const at = now();
    const accessToken = sign(key, 'access', { c: clientId, aud: auth.resource, j: randomId() } satisfies Access, accessSeconds, at);
    const refreshToken = sign(key, 'refresh', { c: clientId, aud: auth.resource, f: family, n: counter } satisfies Refresh, refreshSeconds, at);
    return {
      status: 200,
      headers: { 'cache-control': 'no-store', pragma: 'no-cache' },
      body: JSON.stringify({ access_token: accessToken, token_type: 'Bearer', expires_in: accessSeconds, refresh_token: refreshToken, scope: 'devos' }),
    };
  }

  function pruneUsed(): void {
    const at = now().getTime();
    for (const [id, expires] of used) if (expires <= at) used.delete(id);
  }

  function codeGrant(form: URLSearchParams): RouteResponse {
    const clientId = form.get('client_id') ?? '';
    const code = asRecord<Code>(verify(key, 'code', form.get('code') ?? '', now()), ['c', 'r', 'ch', 'res', 'j']);
    if (clientOf(clientId) === null) return oauthError(401, 'invalid_client');
    const resource = form.get('resource') ?? '';
    if (resource === '' || (form.get('code_verifier') ?? '') === '') return oauthError(400, 'invalid_request');
    pruneUsed();
    if (code === null || used.has(code.j)) return oauthError(400, 'invalid_grant');
    used.set(code.j, now().getTime() + codeSeconds * 1000);
    if (code.c !== clientId || code.r !== form.get('redirect_uri') || code.res !== resource || resource !== auth.resource) return oauthError(400, 'invalid_grant');
    if (s256(form.get('code_verifier') ?? '') !== code.ch) return oauthError(400, 'invalid_grant');
    const { family, counter } = families.start();
    return issue(clientId, family, counter);
  }

  function refreshGrant(form: URLSearchParams): RouteResponse {
    const clientId = form.get('client_id') ?? '';
    const token = asRecord<Refresh>(verify(key, 'refresh', form.get('refresh_token') ?? '', now()), ['c', 'aud', 'f', 'n']);
    if (token === null) return oauthError(400, 'invalid_grant');
    if (token.c !== clientId || clientOf(clientId) === null) return oauthError(400, 'invalid_grant');
    const resource = form.get('resource');
    if ((resource !== null && resource !== auth.resource) || token.aud !== auth.resource) return oauthError(400, 'invalid_grant');
    const next = families.rotate(token.f, token.n);
    if (typeof next !== 'number') return oauthError(400, 'invalid_grant');
    return issue(clientId, token.f, next);
  }

  return [
    {
      method: 'GET',
      callers: 'public',
      path: '/.well-known/oauth-protected-resource/mcp',
      match: (path) => (path === '/.well-known/oauth-protected-resource/mcp' ? {} : null),
      handle: () => jsonResponse(200, protectedResourceMetadata(auth.issuer)),
    },
    {
      method: 'GET',
      callers: 'public',
      path: '/.well-known/oauth-authorization-server',
      match: (path) => (path === '/.well-known/oauth-authorization-server' ? {} : null),
      handle: () => jsonResponse(200, authorizationServerMetadata(auth.issuer)),
    },
    {
      method: 'POST',
      callers: 'public',
      path: '/oauth/register',
      match: (path) => (path === '/oauth/register' ? {} : null),
      handle(request) {
        const body = request.body;
        if (!isObject(body)) return oauthError(400, 'invalid_client_metadata');
        const uris = body.redirect_uris;
        if (!Array.isArray(uris) || uris.length === 0 || uris.length > 10 || !uris.every((uri) => typeof uri === 'string')) return oauthError(400, 'invalid_redirect_uri');
        if (!(uris).every((uri) => allowedRedirect(uri, auth.redirectUris))) return oauthError(400, 'invalid_redirect_uri');
        const method = body.token_endpoint_auth_method;
        if (method !== undefined && method !== 'none') return oauthError(400, 'invalid_client_metadata');
        const grants = body.grant_types;
        if (grants !== undefined && (!Array.isArray(grants) || !grants.every((grant) => grant === 'authorization_code' || grant === 'refresh_token'))) return oauthError(400, 'invalid_client_metadata');
        const responses = body.response_types;
        if (responses !== undefined && (!Array.isArray(responses) || !responses.every((type) => type === 'code'))) return oauthError(400, 'invalid_client_metadata');
        const name = typeof body.client_name === 'string' ? body.client_name.slice(0, 100) : 'unnamed client';
        const clientId = sign(key, 'client', { n: name, r: uris } satisfies Client, null, now());
        return {
          status: 201,
          headers: { 'cache-control': 'no-store' },
          body: JSON.stringify({
            client_id: clientId,
            client_name: name,
            redirect_uris: uris,
            grant_types: ['authorization_code', 'refresh_token'],
            response_types: ['code'],
            token_endpoint_auth_method: 'none',
          }),
        };
      },
    },
    {
      method: 'GET',
      callers: 'browser',
      path: '/oauth/authorize',
      match: (path) => (path === '/oauth/authorize' ? {} : null),
      handle(request) {
        const query = new URL(request.url).searchParams;
        const clientId = query.get('client_id') ?? '';
        const redirectUri = query.get('redirect_uri') ?? '';
        const client = clientOf(clientId);
        if (client === null || !client.r.includes(redirectUri) || !allowedRedirect(redirectUri, auth.redirectUris)) {
          return page(400, 'Invalid request', '<p>The client or its return address is not valid. No session was started.</p>');
        }
        const state = query.get('state');
        const scope = query.get('scope');
        const challenge = query.get('code_challenge') ?? '';
        if (
          query.get('response_type') !== 'code' ||
          query.get('code_challenge_method') !== 'S256' ||
          !challengeShape.test(challenge) ||
          query.get('resource') !== auth.resource
        ) {
          return redirect(back(redirectUri, { error: 'invalid_request', state }));
        }
        if (scope !== null && !scope.split(' ').every((item) => item === 'devos' || item === '')) {
          return redirect(back(redirectUri, { error: 'invalid_scope', state }));
        }
        const nonce = randomId();
        const signed = sign(key, 'request', { c: clientId, r: redirectUri, ch: challenge, s: state, k: nonce } satisfies Request, requestSeconds, now());
        const link = githubAuthorizeUrl(app, signed, s256(githubVerifier(nonce)));
        const host = new URL(redirectUri).host;
        return page(
          200,
          'Connect to DevOS',
          `<p><strong>${escape(client.n)}</strong> asks for access to DevOS. When you finish, you will return to <strong>${escape(host)}</strong>.</p><p><a href="${escape(link)}">Continue with GitHub</a></p>`,
        );
      },
    },
    {
      method: 'GET',
      callers: 'browser',
      path: '/oauth/github/callback',
      match: (path) => (path === '/oauth/github/callback' ? {} : null),
      async handle(request) {
        const query = new URL(request.url).searchParams;
        const signed = asRecord<Request>(verify(key, 'request', query.get('state') ?? '', now()), ['c', 'r', 'ch', 's', 'k']);
        if (signed === null || clientOf(signed.c) === null) {
          return page(400, 'Invalid request', '<p>The request expired or is not valid. Connect again from your client.</p>');
        }
        const githubCode = query.get('code') ?? '';
        const userId = githubCode === '' ? null : await githubUser(app, githubCode, githubVerifier(signed.k)).catch(() => null);
        if (userId === null || String(userId) !== auth.github.userId) {
          return page(403, 'Access denied', '<p>This GitHub account has no access to DevOS. No session was issued.</p>');
        }
        const code = sign(key, 'code', { c: signed.c, r: signed.r, ch: signed.ch, res: auth.resource, j: randomId() } satisfies Code, codeSeconds, now());
        return redirect(back(signed.r, { code, state: signed.s }));
      },
    },
    {
      method: 'POST',
      callers: 'public',
      path: '/oauth/token',
      body: 'raw',
      match: (path) => (path === '/oauth/token' ? {} : null),
      handle(request) {
        const form = new URLSearchParams(request.rawBody.toString('utf8'));
        switch (form.get('grant_type')) {
          case 'authorization_code':
            return codeGrant(form);
          case 'refresh_token':
            return refreshGrant(form);
          case null:
            return oauthError(400, 'invalid_request');
          default:
            return oauthError(400, 'unsupported_grant_type');
        }
      },
    },
  ];
}

export function sessionVerifier(auth: AuthConfig, now: () => Date): (value: string) => boolean {
  return (value) => {
    const token = asRecord<Access>(verify(auth.signingKey, 'access', value, now()), ['c', 'aud']);
    return token !== null && token.aud === auth.resource;
  };
}
