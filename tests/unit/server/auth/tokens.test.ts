import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { matchToken, readAutomationTokens } from '../../../../src/server/auth/tokens.ts';

const macValue = 'test-mac-token-made-up-0001';
const n8nValue = 'test-n8n-token-made-up-0002';

describe('readAutomationTokens (R4)', () => {
  test('DEVOS_TOKEN_MAC and DEVOS_TOKEN_N8N give the names mac and n8n', () => {
    const tokens = readAutomationTokens({ DEVOS_TOKEN_MAC: macValue, DEVOS_TOKEN_N8N: n8nValue, HOME: '/x' });
    expect(tokens.map((token) => token.name).sort()).toEqual(['mac', 'n8n']);
  });

  test('only SHA-256 hashes are kept, and no input value is in the structure', () => {
    const tokens = readAutomationTokens({ DEVOS_TOKEN_MAC: macValue });
    const text = JSON.stringify(tokens);
    expect(text).not.toContain(macValue);
    expect(text).not.toContain(Buffer.from(macValue).toString('base64'));
    expect(tokens[0]?.hash).toEqual(createHash('sha256').update(macValue).digest());
  });

  test('the values are deleted from the env object passed in', () => {
    const env: Record<string, string | undefined> = { DEVOS_TOKEN_MAC: macValue, DEVOS_TOKEN_N8N: n8nValue, HOME: '/x' };
    readAutomationTokens(env);
    expect(env).toEqual({ HOME: '/x' });
  });

  test('an empty DEVOS_TOKEN_X= is ignored', () => {
    const env: Record<string, string | undefined> = { DEVOS_TOKEN_X: '', DEVOS_TOKEN_MAC: macValue };
    expect(readAutomationTokens(env).map((token) => token.name)).toEqual(['mac']);
  });
});

describe('matchToken', () => {
  const tokens = readAutomationTokens({ DEVOS_TOKEN_MAC: macValue, DEVOS_TOKEN_N8N: n8nValue });

  test('a known value returns its name', () => {
    expect(matchToken(tokens, macValue)).toBe('mac');
    expect(matchToken(tokens, n8nValue)).toBe('n8n');
  });

  test('a wrong value of the same length returns null', () => {
    expect(matchToken(tokens, macValue.replace(/1$/, '9'))).toBeNull();
  });

  test('an empty value returns null', () => {
    expect(matchToken(tokens, '')).toBeNull();
  });
});
