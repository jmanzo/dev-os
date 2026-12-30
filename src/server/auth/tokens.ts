import { createHash, timingSafeEqual } from 'node:crypto';

export type AutomationToken = { name: string; hash: Buffer };
export type AutomationTokens = readonly AutomationToken[];

const prefix = 'DEVOS_TOKEN_';

function sha256(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

export function readAutomationTokens(env: Record<string, string | undefined>): AutomationToken[] {
  const tokens: AutomationToken[] = [];
  for (const key of Object.keys(env)) {
    if (!key.startsWith(prefix) || key.length === prefix.length) continue;
    const value = env[key];
    Reflect.deleteProperty(env, key);
    if (value === undefined || value === '') continue;
    tokens.push({ name: key.slice(prefix.length).toLowerCase(), hash: sha256(value) });
  }
  return tokens;
}

export function matchToken(tokens: AutomationTokens, value: string): string | null {
  if (value === '') return null;
  const hash = sha256(value);
  let found: string | null = null;
  for (const token of tokens) {
    if (timingSafeEqual(token.hash, hash)) found = token.name;
  }
  return found;
}
