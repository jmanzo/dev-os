/* eslint-disable @typescript-eslint/no-deprecated -- the low-level Server takes raw JSON Schema and validates nothing, as FR-011 requires; McpServer validates input against its schemas */
import { ProtocolError, ProtocolErrorCode, Server, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server';
import type { CallToolResult } from '@modelcontextprotocol/server';
import { failureLine } from './http.ts';
import type { Route } from './http.ts';
import { describeOperation, isErrorResult, runOperation } from './operations.ts';
import type { OperationResult, RunContext } from './operations.ts';
import { briefPrompt } from './process.ts';

function toolResult(result: OperationResult): CallToolResult {
  return {
    structuredContent: result,
    content: [{ type: 'text', text: JSON.stringify(result) }],
    isError: isErrorResult(result),
  };
}

function buildServer(context: RunContext): Server {
  const served = context.process;
  const server = new Server(
    { name: 'devos', version: '0.0.0' },
    { capabilities: { tools: {}, ...(served ? { prompts: {} } : {}) }, ...(served ? { instructions: served.serverInstructions } : {}) },
  );
  if (served) {
    server.setRequestHandler('prompts/list', () => ({
      prompts: [
        { name: 'standup', description: 'Start the working session: read the standup and follow its procedure.' },
        {
          name: 'brief',
          description: 'Read one engagement to work on it, named in the latest standup.',
          arguments: [{ name: 'engagement', description: 'The engagement to work on, as the owner names it.', required: true }],
        },
        { name: 'cutover', description: 'Run the cutover: draft, check and load one import manifest per engagement, then freeze the bitácoras.' },
      ],
    }));
    server.setRequestHandler('prompts/get', (request) => {
      const { name } = request.params;
      const message = (text: string) => ({ messages: [{ role: 'user' as const, content: { type: 'text' as const, text } }] });
      if (name === 'standup') return message(served.promptStandup);
      if (name === 'cutover') return message(served.cutover);
      if (name === 'brief') {
        const engagement = request.params.arguments?.engagement;
        if (typeof engagement !== 'string' || engagement.trim() === '') throw new ProtocolError(ProtocolErrorCode.InvalidParams, 'Missing required argument: engagement');
        return message(briefPrompt(served.promptBrief, engagement));
      }
      throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Unknown prompt: ${name}`);
    });
  }
  server.setRequestHandler('tools/list', () => ({
    tools: context.operations.map((operation) => {
      const description = describeOperation(operation);
      return { ...description, inputSchema: description.inputSchema as { type: 'object' } };
    }),
  }));
  server.setRequestHandler('tools/call', (request) => {
    try {
      return toolResult(runOperation(context, request.params.name, request.params.arguments));
    } catch (error) {
      console.error(failureLine(error));
      return toolResult({ status: 'failed', reason: 'not_stored' });
    }
  });
  return server;
}

export function mcpDoorRoutes(context: RunContext): Route[] {
  return [
    {
      method: 'POST',
      callers: 'any',
      match: (path) => (path === '/mcp' ? {} : null),
      async handle(request) {
        const server = buildServer(context);
        const transport = new WebStandardStreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
          enableJsonResponse: true,
        });
        await server.connect(transport);
        try {
          const headers = new Headers();
          for (const [name, value] of Object.entries(request.headers)) {
            if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(',') : value);
          }
          const response = await transport.handleRequest(
            new Request(request.url, { method: 'POST', headers, body: new Uint8Array(request.rawBody) }),
            { parsedBody: request.body },
          );
          return {
            status: response.status,
            headers: Object.fromEntries(response.headers),
            body: new Uint8Array(await response.arrayBuffer()),
          };
        } finally {
          await transport.close();
        }
      },
    },
  ];
}
