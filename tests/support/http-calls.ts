import { request as httpRequest } from 'node:http';
import type { OperationResult } from '../../src/server/operations.ts';

export type Call = { status: number; result: OperationResult };

export async function callOperation(port: number, name: string, input: unknown): Promise<Call> {
  const response = await fetch(`http://127.0.0.1:${String(port)}/operations/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  return { status: response.status, result: (await response.json()) as OperationResult };
}

export function noteWrite(subjectId: string, version: number, key: string, notes: string[]) {
  return {
    subject: { kind: 'engagement', id: subjectId },
    version,
    idempotencyKey: key,
    events: notes.map((note) => ({ type: 'test_noted', data: { note } })),
  };
}

export async function readNotes(port: number, subjectId: string): Promise<string[]> {
  const { result } = await callOperation(port, 'read_events', { subject: { kind: 'engagement', id: subjectId } });
  if (result.status !== 'ok' || !('events' in result)) throw new Error(`read failed: ${JSON.stringify(result)}`);
  return result.events.map((event) => String(event.data.note));
}

export type RawResponse = { status: number; headers: Record<string, string | string[] | undefined>; text: string };

export function rawRequest(options: {
  port: number;
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: string;
  host?: string;
}): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      {
        host: '127.0.0.1',
        port: options.port,
        method: options.method,
        path: options.path,
        headers: { host: options.host ?? `127.0.0.1:${String(options.port)}`, ...options.headers },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => { resolve({ status: response.statusCode ?? 0, headers: response.headers, text: Buffer.concat(chunks).toString('utf8') }); },
        );
      },
    );
    request.on('error', reject);
    request.end(options.body);
  });
}
