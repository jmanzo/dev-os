import { createServer } from 'node:http';
import type { IncomingHttpHeaders, IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { RejectionEntry } from '../core/events/index.ts';
import { callerOf, unauthenticated } from './auth/bearer.ts';
import type { Caller, VerifySession } from './auth/bearer.ts';
import type { AutomationTokens } from './auth/tokens.ts';
import type { AuthConfig } from './config.ts';
import { limits as defaultLimits } from './limits.ts';
import type { Limits } from './limits.ts';
import { invalid, logDoorRejection } from './operations.ts';
import type { Invalid, OperationResult } from './operations.ts';

export type GuardRequest = { method: string; path: string; headers: IncomingHttpHeaders };
export type Refusal = { status: number; headers?: Record<string, string>; result: Invalid };

export type RouteRequest = GuardRequest & { body: unknown; rawBody: Buffer; url: string; caller: Caller | null };
export type RouteResponse = { status: number; headers?: Record<string, string>; body: string | Uint8Array };
export type RouteCallers = 'browser' | 'public' | 'tokens' | 'any';
export type Route = {
  method: string;
  callers: RouteCallers;
  path?: string;
  body?: 'json' | 'raw';
  match(path: string): Record<string, string> | null;
  handle(request: RouteRequest, params: Record<string, string>): Promise<RouteResponse> | RouteResponse;
};

export type AccessLine = {
  time: string;
  caller: string;
  method: string;
  path: string;
  operation?: string;
  tool?: string;
  status: number;
  ms: number;
};

export type HttpServerOptions = {
  routes: readonly Route[];
  logRejection: (entry: RejectionEntry) => void;
  limits?: Limits;
  auth?: AuthConfig | null;
  tokens?: AutomationTokens;
  verifySession?: VerifySession;
  writeAccess?: (line: string) => void;
  now?: () => Date;
};

export type GuardOptions = {
  port: number;
  auth: AuthConfig | null;
  publicPaths: readonly string[];
  browserPaths: readonly string[];
  tokens: AutomationTokens;
  verifySession: VerifySession;
};

export type Guarded = { refusal: Refusal } | { refusal: null; caller: Caller | null };

function loopbackHosts(port: number): string[] {
  const value = String(port);
  return [`127.0.0.1:${value}`, `localhost:${value}`, `[::1]:${value}`];
}

export function guardRequest(request: GuardRequest, options: GuardOptions): Guarded {
  const host = request.headers.host?.toLowerCase();
  const loopback = loopbackHosts(options.port);
  if (options.auth === null) {
    if (host === undefined || !loopback.includes(host)) return { refusal: { status: 421, result: invalid('host', 'not_local') } };
  } else {
    const publicHost = new URL(options.auth.publicUrl).host;
    if (host === undefined || (host !== publicHost && !loopback.includes(host))) {
      return { refusal: { status: 421, result: invalid('host', 'not_allowed') } };
    }
    if (options.browserPaths.includes(request.path)) return { refusal: null, caller: null };
  }
  if (request.headers.origin !== undefined) {
    return { refusal: { status: 403, result: invalid('origin', 'not_allowed') } };
  }
  if (options.auth !== null && options.publicPaths.includes(request.path)) return { refusal: null, caller: null };
  let caller: Caller | null = null;
  if (options.auth !== null) {
    caller = callerOf(request.headers, options);
    if (caller === null) return { refusal: unauthenticated(options.auth) };
  }
  if (request.method === 'POST') {
    const mediaType = (request.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase();
    if (mediaType !== 'application/json') {
      return { refusal: { status: 415, result: invalid('content_type', 'not_json') } };
    }
  }
  return { refusal: null, caller };
}

export function allowedOn(callers: RouteCallers, caller: Caller | null, auth: AuthConfig | null): boolean {
  if (auth === null || callers !== 'tokens') return true;
  return caller?.kind === 'token';
}

export function httpStatusOf(result: OperationResult): number {
  switch (result.status) {
    case 'accepted':
    case 'ok':
      return 200;
    case 'failed':
      return 500;
    case 'rejected':
      switch (result.reason) {
        case 'stale':
        case 'key_conflict':
          return 409;
        case 'void_not_allowed':
          return 422;
        case 'invalid':
          if (result.field === 'body' && result.rule === 'max_bytes') return 413;
          if (result.field === 'body' || result.field === 'operation') return 400;
          if (result.field === 'path') return 404;
          if (result.field === 'method') return 405;
          return 422;
      }
  }
}

export function jsonResponse(status: number, value: unknown): RouteResponse {
  return { status, body: JSON.stringify(value) };
}

export function resultResponse(result: OperationResult): RouteResponse {
  return jsonResponse(httpStatusOf(result), result);
}

export function failureLine(error: unknown): string {
  if (!(error instanceof Error)) return 'devos: failure: unknown';
  const code = (error as { code?: unknown }).code;
  return `devos: failure: ${error.constructor.name}${typeof code === 'string' && /^[A-Z0-9_]{1,64}$/.test(code) ? ` ${code}` : ''}`;
}

const nameShape = /^[a-z][a-z0-9_]{0,63}$/;

function namesOf(path: string, body: unknown): { operation?: string; tool?: string } {
  if (path.startsWith('/operations/')) {
    const operation = path.slice('/operations/'.length);
    return nameShape.test(operation) ? { operation } : {};
  }
  if (path === '/mcp' && typeof body === 'object' && body !== null && !Array.isArray(body)) {
    const message = body as { method?: unknown; params?: { name?: unknown } };
    const tool = message.method === 'tools/call' ? message.params?.name : undefined;
    return typeof tool === 'string' && nameShape.test(tool) ? { tool } : {};
  }
  return {};
}

function send(res: ServerResponse, response: RouteResponse, close = false): void {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...response.headers };
  if (close) headers.connection = 'close';
  res.writeHead(response.status, headers);
  res.end(response.body);
}

type Body = { kind: 'complete'; bytes: Buffer } | { kind: 'too_big' } | { kind: 'flood' };

function readBody(req: IncomingMessage, limits: Limits): Promise<Body> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const declared = Number(req.headers['content-length'] ?? 0);
    let total = 0;
    let done = false;
    const finish = (body: Body): void => {
      if (done) return;
      done = true;
      chunks.length = 0;
      resolve(body);
    };
    if (declared > limits.maxBodyBytes + limits.maxDrainBytes) {
      finish({ kind: 'flood' });
      return;
    }
    req.on('data', (chunk: Buffer) => {
      if (done) return;
      total += chunk.length;
      if (total > limits.maxBodyBytes + limits.maxDrainBytes) {
        finish({ kind: 'flood' });
        return;
      }
      if (total <= limits.maxBodyBytes && declared <= limits.maxBodyBytes) chunks.push(chunk);
      else chunks.length = 0;
    });
    req.on('end', () => {
      finish(total > limits.maxBodyBytes || declared > limits.maxBodyBytes ? { kind: 'too_big' } : { kind: 'complete', bytes: Buffer.concat(chunks) });
    });
    req.on('error', reject);
  });
}

export function createHttpServer(options: HttpServerOptions): Server {
  const limits = options.limits ?? defaultLimits;
  const auth = options.auth ?? null;
  const tokens = options.tokens ?? [];
  const verifySession = options.verifySession ?? (() => false);
  const writeAccess = options.writeAccess ?? ((line: string) => { process.stdout.write(line); });
  const now = options.now ?? (() => new Date());
  const pathsOf = (callers: RouteCallers) => options.routes.flatMap((route) => (route.callers === callers && route.path !== undefined ? [route.path] : []));
  const publicPaths = pathsOf('public');
  const browserPaths = pathsOf('browser');
  const connectionsCheckingInterval = Math.max(
    10,
    Math.min(1000, Math.floor(Math.min(limits.requestTimeoutMs, limits.headersTimeoutMs) / 2)),
  );
  const server: Server = createServer({ connectionsCheckingInterval }, (req, res) => {
    const started = now();
    const access: { caller: string; path: string; names: { operation?: string; tool?: string } } = {
      caller: 'none',
      path: new URL(req.url ?? '/', 'http://local').pathname,
      names: {},
    };
    res.once('finish', () => {
      const line: AccessLine = {
        time: started.toISOString(),
        caller: access.caller,
        method: req.method ?? 'GET',
        path: access.path,
        ...access.names,
        status: res.statusCode,
        ms: Math.max(0, now().getTime() - started.getTime()),
      };
      writeAccess(`${JSON.stringify(line)}\n`);
    });
    void handle(req, res, access).catch((error: unknown) => {
      console.error(failureLine(error));
      if (!res.headersSent) send(res, jsonResponse(500, { status: 'failed', reason: 'not_stored' }), true);
      else res.destroy();
    });
  });

  async function handle(req: IncomingMessage, res: ServerResponse, access: { caller: string; names: { operation?: string; tool?: string } }): Promise<void> {
    const method = req.method ?? 'GET';
    const path = new URL(req.url ?? '/', 'http://local').pathname;
    const port = (server.address() as AddressInfo).port;
    const request = { method, path, headers: req.headers };
    const guarded = guardRequest(request, { port, auth, publicPaths, browserPaths, tokens, verifySession });
    if (guarded.refusal !== null) {
      const { refusal } = guarded;
      send(res, { status: refusal.status, ...(refusal.headers ? { headers: refusal.headers } : {}), body: JSON.stringify(refusal.result) });
      return;
    }
    const { caller } = guarded;
    if (caller !== null) access.caller = caller.caller;
    const matched = options.routes
      .map((route) => ({ route, params: route.match(path) }))
      .filter((candidate): candidate is { route: Route; params: Record<string, string> } => candidate.params !== null);
    if (matched.length === 0) {
      send(res, resultResponse(invalid('path', 'unknown')));
      return;
    }
    const target = matched.find((candidate) => candidate.route.method === method);
    if (!target) {
      send(res, resultResponse(invalid('method', 'unknown')));
      return;
    }
    if (!allowedOn(target.route.callers, caller, auth)) {
      send(res, jsonResponse(403, invalid('authorization', 'not_allowed')));
      return;
    }
    const read = await readBody(req, limits);
    if (read.kind !== 'complete') {
      const result = invalid('body', 'max_bytes');
      logDoorRejection(options.logRejection, result, undefined);
      send(res, resultResponse(result), read.kind === 'flood');
      return;
    }
    const rawBody = read.bytes;
    let body: unknown;
    if (method === 'POST' && target.route.body !== 'raw') {
      try {
        body = JSON.parse(rawBody.toString('utf8'));
      } catch {
        const result = invalid('body', 'json');
        logDoorRejection(options.logRejection, result, undefined);
        send(res, resultResponse(result));
        return;
      }
    }
    access.names = namesOf(path, body);
    const url = `http://${req.headers.host ?? ''}${req.url ?? '/'}`;
    send(res, await target.route.handle({ ...request, body, rawBody, url, caller }, target.params));
  }

  server.requestTimeout = limits.requestTimeoutMs;
  server.headersTimeout = limits.headersTimeoutMs;
  server.keepAliveTimeout = limits.keepAliveTimeoutMs;
  return server;
}
