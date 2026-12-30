import { ConfigError } from '../server/config.ts';
import { readKeychain } from './keychain.ts';
import type { SecretReader } from './keychain.ts';

export type ServerAddress = { url: string; token?: string };

export class UnreachableError extends Error {
  readonly url: string;

  constructor(url: string) {
    super(`server unreachable: ${url}`);
    this.url = url;
  }
}

export class UnauthorizedError extends Error {
  readonly url: string;

  constructor(url: string) {
    super(`server refused the credential: ${url}`);
    this.url = url;
  }
}

const loopbackNames = ['127.0.0.1', 'localhost', '[::1]'];

export function isLoopbackUrl(url: string): boolean {
  return loopbackNames.includes(new URL(url).hostname);
}

export function localServer(host: string, port: number): ServerAddress {
  const name = host.includes(':') ? `[${host}]` : host;
  return { url: `http://${name}:${String(port)}` };
}

export async function serverOf(env: Readonly<Record<string, string | undefined>>, readSecret: SecretReader = readKeychain): Promise<ServerAddress> {
  const url = (env.DEVOS_SERVER_URL ?? `http://127.0.0.1:${env.DEVOS_PORT ?? '4870'}`).replace(/\/+$/, '');
  if (isLoopbackUrl(url) && env.DEVOS_KEYCHAIN_ITEM === undefined) return { url };
  const item = env.DEVOS_KEYCHAIN_ITEM ?? 'devos-mac';
  const token = await readSecret(item);
  if (token === null) throw new ConfigError('missing_mac_token', item);
  return { url, token };
}

async function send(server: ServerAddress, path: string, init: RequestInit = {}): Promise<Response> {
  const url = `${server.url}${path}`;
  const headers = new Headers(init.headers);
  if (server.token !== undefined) headers.set('authorization', `Bearer ${server.token}`);
  let response: Response;
  try {
    response = await fetch(url, { ...init, headers });
  } catch {
    throw new UnreachableError(url);
  }
  if (response.status === 401) {
    await response.body?.cancel();
    throw new UnauthorizedError(server.url);
  }
  return response;
}

export function getRaw(server: ServerAddress, path: string): Promise<Response> {
  return send(server, path);
}

export async function postJson(server: ServerAddress, path: string, body: unknown): Promise<{ status: number; body: unknown }> {
  const response = await send(server, path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
}

export async function callOperation<T = Record<string, unknown>>(server: ServerAddress, name: string, body: unknown): Promise<T> {
  return (await postJson(server, `/operations/${name}`, body)).body as T;
}
