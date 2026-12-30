import { describe, expect, test } from 'vitest';
import { crmDomain } from '../../../src/core/crm/index.ts';
import { domainEnums } from '../../../src/core/enums.ts';
import { shippedEventTypes } from '../../../src/core/events/index.ts';
import { operations } from '../../../src/server/operations.ts';
import { withAuthOwner } from '../../support/auth.ts';
import { withOwner } from '../../support/doors.ts';

type Branches = { properties: { events: { items: { oneOf: unknown[] } } } };

describe('the counts after spec 017', () => {
  test('10 domain tables, 6 enums, 20 tools on both doors, and 44 event types of which append_events lists 35', async () => {
    await withOwner(
      async (doors) => {
        const tables = doors.owner.database
          .prepare<[], { name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name <> 'schema_migration' ORDER BY name")
          .all()
          .map((row) => row.name);
        expect(tables).toHaveLength(10);
        expect(Object.keys(domainEnums)).toHaveLength(6);
        const http = await doors.http.list();
        const mcp = await doors.mcp.list();
        expect(http).toHaveLength(20);
        expect(http.map((operation) => operation.name)).toEqual(expect.arrayContaining(['standup', 'engagement_brief']));
        expect(mcp.map((tool) => tool.name).sort()).toEqual(http.map((operation) => operation.name).sort());
        const append = http.find((operation) => operation.name === 'append_events');
        expect((append?.inputSchema as Branches).properties.events.items.oneOf).toHaveLength(35);
        expect(shippedEventTypes).toHaveLength(44);
        const prompts = await doors.mcp.listPrompts();
        expect(prompts.map((prompt) => prompt.name).sort()).toEqual(['brief', 'cutover', 'standup']);
      },
      { domain: crmDomain, registry: shippedEventTypes },
    );
  });

  test('under auth, the http door still lists 20 operations to an automation token', async () => {
    await withAuthOwner(async (doors) => {
      expect(await doors.http.list()).toHaveLength(20);
    });
  });

  test('no tool names, describes or takes anything about leads, touches or prospecting', () => {
    const words = (name: string, text: string) => (name === 'acquisition_report' ? text.replace('prospects', '') : text).match(/\w*(lead|touch|prospect)\w*/gi) ?? [];
    const found = operations.flatMap((operation) => words(operation.name, JSON.stringify([operation.name, operation.description, operation.inputSchema])).map((word) => `${operation.name}: ${word}`));
    expect(found).toEqual([]);
  });
});
