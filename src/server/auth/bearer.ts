import type { IncomingHttpHeaders } from 'node:http';
import type { AuthConfig } from '../config.ts';
import { invalid } from '../operations.ts';
import type { Invalid } from '../operations.ts';
import { matchToken } from './tokens.ts';
import type { AutomationTokens } from './tokens.ts';

export type Caller = { caller: 'owner' | `token:${string}`; kind: 'session' | 'token' };
export type VerifySession = (value: string) => boolean;

export function bearerOf(headers: IncomingHttpHeaders): string | null {
  const header = headers.authorization;
  if (header === undefined) return null;
  const match = /^Bearer ([\x21-\x7e]+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}

export function callerOf(headers: IncomingHttpHeaders, options: { tokens: AutomationTokens; verifySession: VerifySession }): Caller | null {
  const value = bearerOf(headers);
  if (value === null) return null;
  const name = matchToken(options.tokens, value);
  if (name !== null) return { caller: `token:${name}`, kind: 'token' };
  if (options.verifySession(value)) return { caller: 'owner', kind: 'session' };
  return null;
}

export function challengeOf(auth: AuthConfig): string {
  return `Bearer resource_metadata="${auth.issuer}/.well-known/oauth-protected-resource/mcp", scope="devos"`;
}

export function unauthenticated(auth: AuthConfig): { status: 401; headers: Record<string, string>; result: Invalid } {
  return { status: 401, headers: { 'www-authenticate': challengeOf(auth) }, result: invalid('authorization', 'unauthenticated') };
}
