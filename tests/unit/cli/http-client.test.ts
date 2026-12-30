import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { callOperation, serverOf, UnauthorizedError, UnreachableError } from '../../../src/cli/http-client.ts';
import { main } from '../../../src/cli/main.ts';
import { ConfigError } from '../../../src/server/config.ts';

const servers: Server[] = [];

async function serve(handler: (path: string, body: string, headers: Record<string, string | string[] | undefined>) => { status: number; body: unknown }): Promise<number> {
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => (body += chunk.toString()));
    request.on('end', () => {
      const answer = handler(request.url ?? '', body, request.headers);
      response.writeHead(answer.status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(answer.body));
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
}

afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise((resolve) => server.close(resolve));
});

describe('callOperation', () => {
  test('posts JSON to /operations/<name> and returns an accepted result', async () => {
    const port = await serve((path, body) => ({ status: 200, body: { status: 'accepted', path, echo: JSON.parse(body) as unknown } }));
    expect(await callOperation({ url: `http://127.0.0.1:${String(port)}` }, 'append_events', { a: 1 })).toEqual({ status: 'accepted', path: '/operations/append_events', echo: { a: 1 } });
  });

  test('returns a rejected result as it came', async () => {
    const port = await serve(() => ({ status: 409, body: { status: 'rejected', reason: 'key_conflict' } }));
    expect(await callOperation({ url: `http://127.0.0.1:${String(port)}` }, 'append_events', {})).toEqual({ status: 'rejected', reason: 'key_conflict' });
  });

  test('throws UnreachableError when nothing listens', async () => {
    const port = await serve(() => ({ status: 200, body: {} }));
    for (const server of servers.splice(0)) await new Promise((resolve) => server.close(resolve));
    await expect(callOperation({ url: `http://127.0.0.1:${String(port)}` }, 'standup', {})).rejects.toBeInstanceOf(UnreachableError);
  });
});

const macToken = 'test-mac-token-made-up-0001';

describe('serverOf (spec 011)', () => {
  test('defaults to http://127.0.0.1:4870 with no token', async () => {
    expect(await serverOf({}, () => Promise.reject(new Error('not read')))).toEqual({ url: 'http://127.0.0.1:4870' });
  });

  test('a loopback DEVOS_SERVER_URL reads no token', async () => {
    expect(await serverOf({ DEVOS_SERVER_URL: 'http://127.0.0.1:5000' }, () => Promise.reject(new Error('not read')))).toEqual({ url: 'http://127.0.0.1:5000' });
  });

  test('a remote DEVOS_SERVER_URL reads the token from the Keychain item', async () => {
    const items: string[] = [];
    const server = await serverOf({ DEVOS_SERVER_URL: 'https://devos-test.fly.dev/' }, (item) => {
      items.push(item);
      return Promise.resolve(macToken);
    });
    expect(server).toEqual({ url: 'https://devos-test.fly.dev', token: macToken });
    expect(items).toEqual(['devos-mac']);
  });

  test('DEVOS_KEYCHAIN_ITEM names the item, and makes a loopback URL read it too', async () => {
    const items: string[] = [];
    await serverOf({ DEVOS_SERVER_URL: 'http://127.0.0.1:5000', DEVOS_KEYCHAIN_ITEM: 'devos-test' }, (item) => {
      items.push(item);
      return Promise.resolve(macToken);
    });
    expect(items).toEqual(['devos-test']);
  });

  test('a missing Keychain item throws a ConfigError missing_mac_token', async () => {
    const error = await serverOf({ DEVOS_SERVER_URL: 'https://devos-test.fly.dev' }, () => Promise.resolve(null)).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ConfigError);
    expect(error).toMatchObject({ reason: 'missing_mac_token', value: 'devos-mac' });
  });
});

describe('the bearer token', () => {
  test('callOperation sends Authorization: Bearer when the server has a token', async () => {
    const seen: unknown[] = [];
    const port = await serve((_path, _body, headers) => {
      seen.push(headers.authorization);
      return { status: 200, body: { status: 'ok' } };
    });
    await callOperation({ url: `http://127.0.0.1:${String(port)}`, token: macToken }, 'standup', {});
    expect(seen).toEqual([`Bearer ${macToken}`]);
  });

  test('a 401 answer throws UnauthorizedError', async () => {
    const port = await serve(() => ({ status: 401, body: { status: 'rejected' } }));
    await expect(callOperation({ url: `http://127.0.0.1:${String(port)}`, token: 'wrong' }, 'standup', {})).rejects.toBeInstanceOf(UnauthorizedError);
  });

  test('main turns UnauthorizedError into exit code 5, without printing the token', async () => {
    const port = await serve(() => ({ status: 401, body: { status: 'rejected' } }));
    const errors: string[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((line: unknown) => { errors.push(String(line)); });
    const spyLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      const code = await main(['check-paths'], { DEVOS_SERVER_URL: `http://127.0.0.1:${String(port)}`, DEVOS_KEYCHAIN_ITEM: 'devos-test' }, { readSecret: () => Promise.resolve(macToken) });
      expect(code).toBe(5);
    } finally {
      spy.mockRestore();
      spyLog.mockRestore();
    }
    expect(errors.join('\n')).toContain('devos: the server rejected the credential');
    expect(errors.join('\n')).not.toContain(macToken);
  });

  test('main turns a missing Keychain item into exit 2 with the item name', async () => {
    const errors: string[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((line: unknown) => { errors.push(String(line)); });
    try {
      const code = await main(['check-paths'], { DEVOS_SERVER_URL: 'https://devos-test.fly.dev' }, { readSecret: () => Promise.resolve(null) });
      expect(code).toBe(2);
    } finally {
      spy.mockRestore();
    }
    expect(errors.join('\n')).toContain("the Mac's token is missing from the Keychain (devos-mac)");
  });
});
