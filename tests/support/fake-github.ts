import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export type FakeGithub = {
  baseUrl: string;
  apiUrl: string;
  setUser(id: number): void;
  requests(): { method: string; path: string; body: string }[];
  stop(): Promise<void>;
};

type Grant = { userId: number; challenge: string; redirectUri: string; clientId: string };

function s256(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

export async function startFakeGithub(options: { userId: number; clientId: string; clientSecret: string }): Promise<FakeGithub> {
  let userId = options.userId;
  const grants = new Map<string, Grant>();
  const tokens = new Map<string, number>();
  const seen: { method: string; path: string; body: string }[] = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => (body += chunk.toString()));
    request.on('end', () => {
      const url = new URL(request.url ?? '/', 'http://fake-github');
      seen.push({ method: request.method ?? 'GET', path: url.pathname, body });
      const json = (status: number, value: unknown): void => {
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(value));
      };
      if (request.method === 'GET' && url.pathname === '/login/oauth/authorize') {
        const redirectUri = url.searchParams.get('redirect_uri') ?? '';
        const clientId = url.searchParams.get('client_id') ?? '';
        const challenge = url.searchParams.get('code_challenge') ?? '';
        if (clientId !== options.clientId || url.searchParams.get('code_challenge_method') !== 'S256' || challenge === '') {
          json(400, { error: 'bad_request' });
          return;
        }
        const code = randomBytes(12).toString('hex');
        grants.set(code, { userId, challenge, redirectUri, clientId });
        const back = new URL(redirectUri);
        back.searchParams.set('code', code);
        back.searchParams.set('state', url.searchParams.get('state') ?? '');
        response.writeHead(302, { location: back.toString() });
        response.end();
        return;
      }
      if (request.method === 'POST' && url.pathname === '/login/oauth/access_token') {
        const form = (request.headers['content-type'] ?? '').includes('json') ? new URLSearchParams(JSON.parse(body) as Record<string, string>) : new URLSearchParams(body);
        const grant = grants.get(form.get('code') ?? '');
        grants.delete(form.get('code') ?? '');
        if (
          grant === undefined ||
          form.get('client_id') !== options.clientId ||
          form.get('client_secret') !== options.clientSecret ||
          form.get('redirect_uri') !== grant.redirectUri ||
          s256(form.get('code_verifier') ?? '') !== grant.challenge
        ) {
          json(200, { error: 'bad_verification_code' });
          return;
        }
        const token = `gho_fake_${randomBytes(12).toString('hex')}`;
        tokens.set(token, grant.userId);
        json(200, { access_token: token, token_type: 'bearer', scope: '' });
        return;
      }
      if (request.method === 'GET' && url.pathname === '/user') {
        const token = (request.headers.authorization ?? '').replace(/^Bearer /i, '');
        const id = tokens.get(token);
        if (id === undefined) {
          json(401, { message: 'Bad credentials' });
          return;
        }
        json(200, { id, login: `user${String(id)}` });
        return;
      }
      json(404, { message: 'Not Found' });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  return {
    baseUrl: base,
    apiUrl: base,
    setUser(id) {
      userId = id;
    },
    requests: () => seen,
    stop: () => new Promise((resolve) => server.close(() => { resolve(); })),
  };
}
