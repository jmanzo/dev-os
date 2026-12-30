import { describe, expect, test } from 'vitest';
import { testTokens, withAuthOwner } from '../../support/auth.ts';

const marker = 'secret-looking-record-content-7f3a';

describe('the access log (R6, FR-014, FR-017)', () => {
  test('a standup over each door with a token logs the caller and the operation or tool name', async () => {
    await withAuthOwner(async (doors) => {
      await doors.http.call('standup', {});
      await doors.mcp.call('standup', {});
      const lines = doors.accessLines();
      expect(lines).toContainEqual(expect.objectContaining({ caller: 'token:mac', method: 'POST', path: '/operations/standup', operation: 'standup', status: 200 }));
      expect(lines).toContainEqual(expect.objectContaining({ caller: 'token:mac', method: 'POST', path: '/mcp', tool: 'standup', status: 200 }));
      for (const line of lines) {
        expect(Object.keys(line).every((key) => ['time', 'caller', 'method', 'path', 'operation', 'tool', 'status', 'ms'].includes(key))).toBe(true);
        expect(typeof line.ms).toBe('number');
      }
    });
  });

  test('the n8n token is logged under its own name', async () => {
    await withAuthOwner(async (doors) => {
      await doors.as(testTokens.n8n).call('standup', {});
      expect(doors.accessLines()).toContainEqual(expect.objectContaining({ caller: 'token:n8n', operation: 'standup' }));
    });
  });

  test('a rejected request is logged with caller none', async () => {
    await withAuthOwner(async (doors) => {
      const response = await doors.as(undefined).post('/operations/standup', '{}');
      expect(response.status).toBe(401);
      expect(doors.accessLines()).toContainEqual(expect.objectContaining({ caller: 'none', path: '/operations/standup', status: 401 }));
    });
  });

  test('no line holds a value from a request body, a query string or a token', async () => {
    await withAuthOwner(async (doors) => {
      await doors.http.call('append_events', {
        subject: { kind: 'engagement', id: 'eng-001' },
        version: 0,
        idempotencyKey: `k-${marker}`,
        events: [{ type: 'test_noted', data: { note: marker } }],
      });
      await doors.mcp.call('append_events', {
        subject: { kind: 'engagement', id: 'eng-002' },
        version: 0,
        idempotencyKey: `k2-${marker}`,
        events: [{ type: 'test_noted', data: { note: marker } }],
      });
      await doors.http.get(`/operations?${marker}=1`);
      const text = JSON.stringify(doors.accessLines());
      expect(text).toContain('append_events');
      expect(text).not.toContain(marker);
      expect(text).not.toContain(testTokens.mac);
    });
  });
});
