import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { shippedEventTypes } from '../../src/core/events/index.ts';
import type { RejectionEntry } from '../../src/core/events/index.ts';
import { readConfig } from '../../src/server/config.ts';
import { startOwner } from '../../src/server/owner.ts';
import type { Owner, OwnerOptions } from '../../src/server/owner.ts';
import type { OperationDescription, OperationResult } from '../../src/server/operations.ts';
import { testEventTypes } from './event-test-types.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));

export type DoorClient = {
  door: 'http' | 'mcp';
  call(name: string, input: unknown): Promise<OperationResult>;
  list(): Promise<OperationDescription[]>;
};

export type RawHttp = { status: number; headers: Headers; text: string };

export type HttpClient = DoorClient & {
  post(path: string, body: string, headers?: Record<string, string>): Promise<RawHttp>;
  get(path: string, headers?: Record<string, string>): Promise<RawHttp>;
};

export type CallToolOutput = {
  isError?: boolean;
  structuredContent?: unknown;
  content: { type: string; text?: string }[];
};

export type PromptMessages = { messages: { role: string; content: { type: string; text?: string } }[] };

export type McpClient = DoorClient & {
  callRaw(name: string, input: unknown): Promise<CallToolOutput>;
  capabilities(): Record<string, unknown> | undefined;
  getInstructions(): string | undefined;
  listPrompts(): Promise<{ name: string; description?: string; arguments?: { name: string; required?: boolean }[] }[]>;
  getPrompt(request: { name: string; arguments?: Record<string, string> }): Promise<PromptMessages>;
};

export type Doors = {
  http: HttpClient;
  mcp: McpClient;
  owner: Owner;
  dataDir: string;
  backupDir: string;
  accessLines(): Record<string, unknown>[];
  logLines(): RejectionEntry[];
  snapshot(): { rows: unknown[]; maxSequence: number };
};

async function raw(response: Response): Promise<RawHttp> {
  return { status: response.status, headers: response.headers, text: await response.text() };
}

export type ClientOptions = { host?: string; token?: string };

export function hostFetch(host: string | undefined): typeof fetch {
  if (host === undefined) return fetch;
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const headers = new Headers(input instanceof Request ? input.headers : undefined);
    new Headers(init?.headers).forEach((value, name) => { headers.set(name, value); });
    const body = init?.body === undefined || init.body === null ? undefined : Buffer.from(await new Response(init.body).arrayBuffer());
    const outgoing: Record<string, string> = { host };
    headers.forEach((value, name) => { outgoing[name] = value; });
    if (body !== undefined) outgoing['content-length'] = String(body.length);
    return new Promise<Response>((resolve, reject) => {
      const request = httpRequest({ host: url.hostname, port: url.port, method: init?.method ?? 'GET', path: `${url.pathname}${url.search}`, headers: outgoing }, (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => {
          const answer = new Headers();
          for (const [name, value] of Object.entries(response.headers)) {
            if (value !== undefined) answer.set(name, Array.isArray(value) ? value.join(', ') : value);
          }
          const status = response.statusCode ?? 0;
          const bytes = Buffer.concat(chunks);
          resolve(new Response([204, 304].includes(status) ? null : bytes, { status, headers: answer }));
        });
        response.on('error', reject);
      });
      request.on('error', reject);
      request.end(body);
    });
  };
}

function authHeaders(token: string | undefined): Record<string, string> {
  return token === undefined ? {} : { authorization: `Bearer ${token}` };
}

export function httpClient(port: number, options: ClientOptions = {}): HttpClient {
  const base = `http://127.0.0.1:${String(port)}`;
  const send = hostFetch(options.host);
  const auth = authHeaders(options.token);
  return {
    door: 'http',
    async call(name, input) {
      const response = await send(`${base}/operations/${name}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...auth },
        body: JSON.stringify(input),
      });
      return (await response.json()) as OperationResult;
    },
    async list() {
      const response = await send(`${base}/operations`, { headers: auth });
      return (await response.json()) as OperationDescription[];
    },
    async post(path, body, headers) {
      return raw(await send(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...auth, ...headers }, body }));
    },
    async get(path, headers) {
      return raw(await send(`${base}${path}`, { headers: { ...auth, ...headers } }));
    },
  };
}

export async function mcpClient(port: number, options: ClientOptions = {}): Promise<McpClient & { close(): Promise<void> }> {
  const client = new Client({ name: 'devos-test', version: '0.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${String(port)}/mcp`), {
      fetch: hostFetch(options.host),
      requestInit: { headers: authHeaders(options.token) },
    }),
  );
  return {
    door: 'mcp',
    async callRaw(name, input) {
      return (await client.callTool({ name, arguments: input as Record<string, unknown> }));
    },
    async call(name, input) {
      const output = (await client.callTool({ name, arguments: input as Record<string, unknown> })) as CallToolOutput;
      const result = output.structuredContent as OperationResult;
      const failing = result.status === 'rejected' || result.status === 'failed';
      if ((output.isError ?? false) !== failing) {
        throw new Error(`isError is ${String(output.isError)} for a ${result.status} result`);
      }
      return result;
    },
    async list() {
      const { tools } = await client.listTools();
      return tools.map((tool) => ({
        name: tool.name,
        description: tool.description ?? '',
        inputSchema: tool.inputSchema,
      }));
    },
    capabilities() {
      return client.getServerCapabilities();
    },
    getInstructions() {
      return client.getInstructions();
    },
    async listPrompts() {
      return (await client.listPrompts()).prompts;
    },
    async getPrompt(request) {
      return client.getPrompt(request);
    },
    close: () => client.close(),
  };
}

export type WithOwnerOptions = OwnerOptions & { backupDir?: string; env?: Record<string, string>; client?: ClientOptions };

export async function withOwner<T>(fn: (doors: Doors) => T | Promise<T>, options: WithOwnerOptions = {}): Promise<T> {
  const dataDir = mkdtempSync(join(tmpdir(), 'devos-test-'));
  const ownBackupDir = options.backupDir === undefined ? mkdtempSync(join(tmpdir(), 'devos-test-')) : undefined;
  const { backupDir = ownBackupDir, env = {}, client = {}, ...ownerOptions } = options;
  const config = readConfig({ ...env, DEVOS_DATA_DIR: dataDir, DEVOS_PORT: '0', DEVOS_BACKUP_DIR: backupDir }, root);
  const access: string[] = [];
  const owner = await startOwner(config, {
    registry: [...shippedEventTypes, ...testEventTypes],
    domain: null,
    writeAccess: (line) => { access.push(line); },
    ...ownerOptions,
  });
  const mcp = await mcpClient(owner.port, client);
  try {
    return await fn({
      http: httpClient(owner.port, client),
      mcp,
      owner,
      dataDir,
      backupDir: config.backupDir,
      accessLines: () => access.join('').split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as Record<string, unknown>),
      logLines() {
        let text = '';
        try {
          text = readFileSync(config.logPath, 'utf8');
        } catch {
          return [];
        }
        return text
          .split('\n')
          .filter((line) => line !== '')
          .map((line) => JSON.parse(line) as RejectionEntry);
      },
      snapshot() {
        const rows = owner.database.prepare('SELECT * FROM event ORDER BY sequence').all();
        const max = owner.database.prepare<[], { max: number }>('SELECT COALESCE(MAX(sequence), 0) AS max FROM event').get();
        return { rows, maxSequence: max?.max ?? 0 };
      },
    });
  } finally {
    await mcp.close().catch(() => undefined);
    await owner.stop();
    rmSync(dataDir, { recursive: true, force: true });
    if (ownBackupDir !== undefined) rmSync(ownBackupDir, { recursive: true, force: true });
  }
}
