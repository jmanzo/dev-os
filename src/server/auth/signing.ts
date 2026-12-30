import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

type Envelope = { t: string; e: number | null; p: unknown };

function mac(key: Buffer, body: string): Buffer {
  return createHmac('sha256', key).update(body).digest();
}

export function sign(key: Buffer, type: string, payload: unknown, ttlSeconds: number | null, now: Date): string {
  const envelope: Envelope = { t: type, e: ttlSeconds === null ? null : Math.floor(now.getTime() / 1000) + ttlSeconds, p: payload };
  const body = Buffer.from(JSON.stringify(envelope)).toString('base64url');
  return `${body}.${mac(key, body).toString('base64url')}`;
}

export function verify(key: Buffer, type: string, token: string, now: Date): unknown {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body = '', signature = ''] = parts;
  if (!/^[A-Za-z0-9_-]+$/.test(body) || !/^[A-Za-z0-9_-]{43}$/.test(signature)) return null;
  const given = Buffer.from(signature, 'base64url');
  const expected = mac(key, body);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  let envelope: Envelope;
  try {
    envelope = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Envelope;
  } catch {
    return null;
  }
  if (envelope.t !== type) return null;
  if (envelope.e !== null && Math.floor(now.getTime() / 1000) >= envelope.e) return null;
  return envelope.p ?? null;
}

export function s256(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

export function randomId(): string {
  return randomBytes(16).toString('base64url');
}
