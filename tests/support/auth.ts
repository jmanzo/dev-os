import { readAutomationTokens } from '../../src/server/auth/tokens.ts';
import { httpClient, mcpClient, withOwner } from './doors.ts';
import type { Doors, HttpClient, McpClient, WithOwnerOptions } from './doors.ts';

export const testPublicUrl = 'https://devos-test.fly.dev';
export const testPublicHost = 'devos-test.fly.dev';
export const testSigningKey = Buffer.alloc(32, 0x5a).toString('base64');
export const testGithubUserId = 1001;
export const testGithub = { clientId: 'test-github-client-id', clientSecret: 'test-github-client-secret-made-up' };
export const testTokens = { mac: 'test-mac-token-made-up-a1b2c3d4e5f6', n8n: 'test-n8n-token-made-up-f6e5d4c3b2a1' };

export function authEnv(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    DEVOS_PUBLIC_URL: testPublicUrl,
    DEVOS_SIGNING_KEY: testSigningKey,
    DEVOS_GITHUB_CLIENT_ID: testGithub.clientId,
    DEVOS_GITHUB_CLIENT_SECRET: testGithub.clientSecret,
    DEVOS_GITHUB_USER_ID: String(testGithubUserId),
    ...overrides,
  };
}

export type AuthDoors = Doors & {
  as(token: string | undefined): HttpClient;
  mcpAs(token: string | undefined): Promise<McpClient & { close(): Promise<void> }>;
};

export async function withAuthOwner<T>(fn: (doors: AuthDoors) => T | Promise<T>, options: WithOwnerOptions = {}): Promise<T> {
  const { env = {}, ...rest } = options;
  const opened: { close(): Promise<void> }[] = [];
  return withOwner(
    async (doors) => {
      try {
        return await fn({
          ...doors,
          as: (token) => httpClient(doors.owner.port, { host: testPublicHost, ...(token === undefined ? {} : { token }) }),
          async mcpAs(token) {
            const client = await mcpClient(doors.owner.port, { host: testPublicHost, ...(token === undefined ? {} : { token }) });
            opened.push(client);
            return client;
          },
        });
      } finally {
        for (const client of opened) await client.close().catch(() => undefined);
      }
    },
    {
      tokens: readAutomationTokens({ DEVOS_TOKEN_MAC: testTokens.mac, DEVOS_TOKEN_N8N: testTokens.n8n }),
      client: { host: testPublicHost, token: testTokens.mac },
      ...rest,
      env: authEnv(env),
    },
  );
}
