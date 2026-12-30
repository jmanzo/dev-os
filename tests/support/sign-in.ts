import { createHash, randomBytes } from 'node:crypto';
import { testPublicUrl } from './auth.ts';
import type { AuthDoors as FullDoors } from './auth.ts';

type AuthDoors = Pick<FullDoors, 'as'>;
import type { RawHttp } from './doors.ts';

export const claudeCallback = 'https://claude.ai/api/mcp/auth_callback';
export const resource = `${testPublicUrl}/mcp`;

export type Tokens = { access_token: string; refresh_token: string; token_type: string; expires_in: number; scope: string };

export function pkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

export function form(values: Record<string, string>): string {
  return new URLSearchParams(values).toString();
}

export async function register(doors: AuthDoors, redirectUris: string[] = [claudeCallback]): Promise<RawHttp> {
  return doors.as(undefined).post('/oauth/register', JSON.stringify({ client_name: 'Claude', redirect_uris: redirectUris }));
}

export function authorizePath(values: Record<string, string>): string {
  return `/oauth/authorize?${new URLSearchParams(values).toString()}`;
}

export function githubLinkOf(page: string): string {
  const match = /href="([^"]+)"/.exec(page);
  if (!match?.[1]) throw new Error(`no link in the page:\n${page}`);
  return match[1].replaceAll('&amp;', '&');
}

export function pathOf(url: string): string {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}`;
}

export type Flow = { clientId: string; verifier: string; callback: RawHttp; code: string | null; state: string | null; iss: string | null };

export async function signIn(doors: AuthDoors, options: { clientState?: string } = {}): Promise<Flow> {
  const registered = await register(doors);
  const { client_id: clientId } = JSON.parse(registered.text) as { client_id: string };
  const { verifier, challenge } = pkce();
  const page = await doors.as(undefined).get(
    authorizePath({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: claudeCallback,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      resource,
      state: options.clientState ?? 'client-state-1',
      scope: 'devos',
    }),
  );
  if (page.status !== 200) throw new Error(`authorize gave ${String(page.status)}: ${page.text}`);
  const toGithub = await fetch(githubLinkOf(page.text), { redirect: 'manual' });
  const back = toGithub.headers.get('location');
  if (back === null) throw new Error(`the fake GitHub did not redirect: ${String(toGithub.status)}`);
  const callback = await doors.as(undefined).get(pathOf(back));
  const location = callback.headers.get('location');
  const params = location === null ? null : new URL(location).searchParams;
  return { clientId, verifier, callback, code: params?.get('code') ?? null, state: params?.get('state') ?? null, iss: params?.get('iss') ?? null };
}

export async function exchange(doors: AuthDoors, flow: Flow, overrides: Record<string, string> = {}): Promise<RawHttp> {
  return doors.as(undefined).post(
    '/oauth/token',
    form({
      grant_type: 'authorization_code',
      code: flow.code ?? '',
      redirect_uri: claudeCallback,
      client_id: flow.clientId,
      code_verifier: flow.verifier,
      resource,
      ...overrides,
    }),
    { 'content-type': 'application/x-www-form-urlencoded' },
  );
}

export async function refresh(doors: AuthDoors, clientId: string, refreshToken: string): Promise<RawHttp> {
  return doors.as(undefined).post('/oauth/token', form({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId, resource }), {
    'content-type': 'application/x-www-form-urlencoded',
  });
}

export function mcpCall(name: string, input: unknown): string {
  return JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input } });
}

export const mcpHeaders = { accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25' };
