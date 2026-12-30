import { connect } from 'node:net';
import type { Socket } from 'node:net';
import { describe, expect, test } from 'vitest';
import { withOwner } from '../../support/doors.ts';
import { expectFasterThan } from '../../support/timing.ts';

const subject = { kind: 'engagement', id: 'eng-001' };

function closedWithin(socket: Socket, ms: number): Promise<number> {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { reject(new Error(`socket still open after ${String(ms)} ms`)); }, ms);
    socket.on('close', () => {
      clearTimeout(timer);
      resolve(Date.now() - started);
    });
    socket.on('error', () => undefined);
    socket.resume();
  });
}

describe('a slow or half-sent client blocks nobody (FR-015, US4-3)', () => {
  const limits = { requestTimeoutMs: 600, headersTimeoutMs: 400, keepAliveTimeoutMs: 1000 };

  test('a stalled body is closed at the request timeout while both doors keep answering', async () => {
    await withOwner(async ({ http, mcp, owner }) => {
      const socket = connect(owner.port, '127.0.0.1');
      socket.write(
        `POST /operations/append_events HTTP/1.1\r\nHost: 127.0.0.1:${String(owner.port)}\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n0123456789`,
      );
      const closing = closedWithin(socket, limits.requestTimeoutMs + 1000 + 1500);
      for (const client of [http, mcp]) {
        const started = Date.now();
        await client.call('read_events', { subject });
        expectFasterThan(Date.now() - started, 100);
      }
      await closing;
    }, { limits });
  });

  test('a socket that sends nothing is closed at the headers timeout', async () => {
    await withOwner(async ({ owner }) => {
      const socket = connect(owner.port, '127.0.0.1');
      await closedWithin(socket, limits.headersTimeoutMs + 1000 + 1500);
    }, { limits });
  });

  test('a write whose client disconnects before the answer is stored, and a retry returns the original', async () => {
    await withOwner(async ({ http, owner }) => {
      const body = JSON.stringify({
        subject,
        version: 0,
        idempotencyKey: 'k-drop-1',
        events: [{ type: 'test_noted', data: { note: 'dropped' } }],
      });
      const socket = connect(owner.port, '127.0.0.1');
      socket.on('error', () => undefined);
      socket.write(
        `POST /operations/append_events HTTP/1.1\r\nHost: 127.0.0.1:${String(owner.port)}\r\nContent-Type: application/json\r\nContent-Length: ${String(Buffer.byteLength(body))}\r\n\r\n${body}`,
        () => socket.destroy(),
      );
      let stored = 0;
      for (let attempt = 0; attempt < 50 && stored === 0; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        const read = await http.call('read_events', { subject });
        stored = read.status === 'ok' && 'events' in read ? read.events.length : 0;
      }
      expect(stored).toBe(1);
      const retry = await http.call('append_events', JSON.parse(body));
      expect(retry).toMatchObject({ status: 'accepted', version: 1 });
      const after = await http.call('read_events', { subject });
      expect(after).toMatchObject({ status: 'ok', version: 1 });
      expect((after as { events: unknown[] }).events).toHaveLength(1);
    });
  });
});

function bodyOf(response: string): string {
  const split = response.indexOf('\r\n\r\n');
  const head = response.slice(0, split).toLowerCase();
  let rest = response.slice(split + 4);
  if (!head.includes('transfer-encoding: chunked')) return rest;
  let body = '';
  for (;;) {
    const end = rest.indexOf('\r\n');
    const size = Number.parseInt(rest.slice(0, end), 16);
    if (!(size > 0)) return body;
    body += rest.slice(end + 2, end + 2 + size);
    rest = rest.slice(end + 4 + size);
  }
}

type Upload = { response: string; writeError: string | null; answeredBeforeBodySent: boolean };

function uploadSlowly(port: number, head: string, chunks: readonly string[]): Promise<Upload> {
  return new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1');
    let response = '';
    let writeError: string | null = null;
    let bodySent = false;
    let answeredBeforeBodySent = false;
    socket.setEncoding('utf8');
    socket.on('data', (data: string) => {
      if (!bodySent) answeredBeforeBodySent = true;
      response += data;
    });
    socket.on('error', (error: NodeJS.ErrnoException) => { writeError ??= error.code ?? error.message; });
    socket.on('close', () => { resolve({ response, writeError, answeredBeforeBodySent }); });
    socket.write(head);
    let index = 0;
    const next = (): void => {
      if (socket.destroyed) return;
      const chunk = chunks[index];
      index += 1;
      if (chunk === undefined) {
        socket.end();
        return;
      }
      if (index === chunks.length) bodySent = true;
      socket.write(chunk, () => setTimeout(next, 30));
    };
    setTimeout(next, 30);
  });
}

describe('an oversized body is answered, not reset (FR-015)', () => {
  const limits = { maxBodyBytes: 1024 };
  const chunkBytes = 256 * 1024;
  const chunks = Array.from({ length: 16 }, () => 'x'.repeat(chunkBytes));
  const tooBig = { status: 'rejected', reason: 'invalid', field: 'body', rule: 'max_bytes' };

  function head(port: number, path: string, length: string): string {
    return `POST ${path} HTTP/1.1\r\nHost: 127.0.0.1:${String(port)}\r\nContent-Type: application/json\r\n${length}\r\n`;
  }

  test.each(['/operations/append_events', '/mcp'])(
    'a client that sends a declared oversized body to %s in full reads the 413 answer',
    async (path) => {
      await withOwner(async (doors) => {
        const { http, owner } = doors;
        const before = doors.snapshot();
        const upload = await uploadSlowly(owner.port, head(owner.port, path, `Content-Length: ${String(16 * chunkBytes)}\r\n`), chunks);
        expect(upload.answeredBeforeBodySent).toBe(false);
        expect(upload.writeError).toBeNull();
        expect(upload.response).toMatch(/^HTTP\/1\.1 413 /);
        expect(JSON.parse(bodyOf(upload.response))).toEqual(tooBig);
        expect(doors.snapshot()).toEqual(before);
        expect(await http.call('read_events', { subject })).toMatchObject({ status: 'ok' });
      }, { limits });
    },
  );

  test('a chunked body that crosses the cap is drained and answered with 413', async () => {
    await withOwner(async ({ owner }) => {
      const encoded = [...chunks.map((chunk) => `${chunkBytes.toString(16)}\r\n${chunk}\r\n`), '0\r\n\r\n'];
      const upload = await uploadSlowly(owner.port, head(owner.port, '/operations/append_events', 'Transfer-Encoding: chunked\r\n'), encoded);
      expect(upload.answeredBeforeBodySent).toBe(false);
      expect(upload.writeError).toBeNull();
      expect(upload.response).toMatch(/^HTTP\/1\.1 413 /);
      expect(JSON.parse(bodyOf(upload.response))).toEqual(tooBig);
    }, { limits });
  });

  test('a body beyond the drain allowance is cut off, nothing is stored, and the owner keeps serving', async () => {
    await withOwner(async (doors) => {
      const { http, owner } = doors;
      const before = doors.snapshot();
      const flood = Array.from({ length: 64 }, () => `${chunkBytes.toString(16)}\r\n${'x'.repeat(chunkBytes)}\r\n`);
      const upload = await uploadSlowly(owner.port, head(owner.port, '/operations/append_events', 'Transfer-Encoding: chunked\r\n'), flood);
      expect(upload.response.length === 0 || upload.response.startsWith('HTTP/1.1 413 ')).toBe(true);
      expect(doors.snapshot()).toEqual(before);
      expect(await http.call('read_events', { subject })).toMatchObject({ status: 'ok' });
    }, { limits: { maxBodyBytes: 1024, maxDrainBytes: chunkBytes } });
  });
});
