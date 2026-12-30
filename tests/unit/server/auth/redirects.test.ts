import { describe, expect, test } from 'vitest';
import { allowedRedirect } from '../../../../src/server/auth/redirects.ts';
import { defaultRedirectUris } from '../../../../src/server/config.ts';

describe('allowedRedirect (R2)', () => {
  test.each([
    'https://claude.ai/api/mcp/auth_callback',
    'https://claude.com/api/mcp/auth_callback',
    'http://localhost:53682/callback',
    'http://127.0.0.1:1/callback',
    'http://localhost/callback',
  ])('%s is accepted', (uri) => {
    expect(allowedRedirect(uri, defaultRedirectUris)).toBe(true);
  });

  test.each([
    'https://claude.ai/api/mcp/auth_callback/x',
    'https://claude.ai/api/mcp/auth_callback?x=1',
    'http://localhost:53682/other',
    'http://localhost:53682/callback?x=1',
    'https://evil.example/callback',
    'http://claude.ai/api/mcp/auth_callback',
    'https://claude.ai/api/mcp/auth_callback#frag',
    'http://localhost:53682/callback#frag',
    'https://localhost:53682/callback',
    'http://user@localhost:53682/callback',
    'http://localhost.evil.example:53682/callback',
    'not a uri',
  ])('%s is refused', (uri) => {
    expect(allowedRedirect(uri, defaultRedirectUris)).toBe(false);
  });

  test('an extra URI is accepted exactly', () => {
    expect(allowedRedirect('https://a.example/cb', [...defaultRedirectUris, 'https://a.example/cb'])).toBe(true);
    expect(allowedRedirect('https://a.example/cb2', [...defaultRedirectUris, 'https://a.example/cb'])).toBe(false);
  });
});
