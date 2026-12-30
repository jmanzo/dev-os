import { failureLine, jsonResponse, resultResponse } from './http.ts';
import type { Route } from './http.ts';
import { describeOperation, runOperation } from './operations.ts';
import type { RunContext } from './operations.ts';

const prefix = '/operations/';

export function httpDoorRoutes(context: RunContext): Route[] {
  return [
    {
      method: 'GET',
      callers: 'tokens',
      match: (path) => (path === '/operations' ? {} : null),
      handle: () => jsonResponse(200, context.operations.map(describeOperation)),
    },
    {
      method: 'POST',
      callers: 'tokens',
      match: (path) => (path.startsWith(prefix) ? { name: path.slice(prefix.length) } : null),
      handle(request, params) {
        try {
          return resultResponse(runOperation(context, params.name ?? '', request.body));
        } catch (error) {
          console.error(failureLine(error));
          return resultResponse({ status: 'failed', reason: 'not_stored' });
        }
      },
    },
  ];
}
