import { describe, expect, test } from 'vitest';
import { randomId, s256, sign, verify } from '../../../../src/server/auth/signing.ts';

const key = Buffer.alloc(32, 1);
const otherKey = Buffer.alloc(32, 2);
const now = new Date('2026-12-09T15:00:00.000Z');
const later = (seconds: number) => new Date(now.getTime() + seconds * 1000);

describe('sign and verify (R3)', () => {
  test('a round trip returns the payload', () => {
    const token = sign(key, 'access', { c: 'client', aud: 'https://x/mcp' }, 3600, now);
    expect(verify(key, 'access', token, later(10))).toEqual({ c: 'client', aud: 'https://x/mcp' });
  });

  test('a token with no lifetime never expires', () => {
    const token = sign(key, 'client', { n: 'Claude' }, null, now);
    expect(verify(key, 'client', token, later(10 * 365 * 86400))).toEqual({ n: 'Claude' });
  });

  test('a changed byte returns null', () => {
    const token = sign(key, 'access', { c: 'client' }, 3600, now);
    const [body = '', mac = ''] = token.split('.');
    const flipped = `${body.slice(0, -2)}${body.endsWith('A') ? 'B' : 'A'}${body.slice(-1)}.${mac}`;
    expect(verify(key, 'access', flipped, now)).toBeNull();
    expect(verify(key, 'access', `${body}.${mac.slice(0, -1)}${mac.endsWith('A') ? 'B' : 'A'}`, now)).toBeNull();
  });

  test('a different key returns null', () => {
    expect(verify(otherKey, 'access', sign(key, 'access', { c: 'x' }, 3600, now), now)).toBeNull();
  });

  test('the wrong type returns null', () => {
    expect(verify(key, 'refresh', sign(key, 'access', { c: 'x' }, 3600, now), now)).toBeNull();
  });

  test('an expired token returns null', () => {
    const token = sign(key, 'access', { c: 'x' }, 3600, now);
    expect(verify(key, 'access', token, later(3599))).not.toBeNull();
    expect(verify(key, 'access', token, later(3600))).toBeNull();
  });

  test.each(['', 'abc', 'a.b.c', '..', 'not base64!.x'])('malformed %j returns null', (token) => {
    expect(verify(key, 'access', token, now)).toBeNull();
  });
});

describe('PKCE', () => {
  test('s256 equals the RFC 7636 appendix B example', () => {
    expect(s256('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });
});

describe('randomId', () => {
  test('is base64url and differs each time', () => {
    const ids = new Set(Array.from({ length: 20 }, () => randomId()));
    expect(ids.size).toBe(20);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });
});
