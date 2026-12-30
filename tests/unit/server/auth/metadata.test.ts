import { describe, expect, test } from 'vitest';
import { authorizationServerMetadata, protectedResourceMetadata } from '../../../../src/server/auth/metadata.ts';

const issuer = 'https://devos-test.fly.dev';

describe('the well-known documents (spec 011)', () => {
  test('Protected Resource Metadata', () => {
    expect(protectedResourceMetadata(issuer)).toEqual({
      resource: 'https://devos-test.fly.dev/mcp',
      authorization_servers: ['https://devos-test.fly.dev'],
      scopes_supported: ['devos'],
      bearer_methods_supported: ['header'],
    });
  });

  test('Authorization Server Metadata', () => {
    expect(authorizationServerMetadata(issuer)).toEqual({
      issuer: 'https://devos-test.fly.dev',
      authorization_endpoint: 'https://devos-test.fly.dev/oauth/authorize',
      token_endpoint: 'https://devos-test.fly.dev/oauth/token',
      registration_endpoint: 'https://devos-test.fly.dev/oauth/register',
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: ['devos'],
      authorization_response_iss_parameter_supported: true,
    });
  });

  test('neither advertises offline_access', () => {
    expect(JSON.stringify([protectedResourceMetadata(issuer), authorizationServerMetadata(issuer)])).not.toContain('offline_access');
  });
});
