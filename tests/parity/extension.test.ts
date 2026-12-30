import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { describeOperation, operations } from '../../src/server/operations.ts';
import type { Operation } from '../../src/server/operations.ts';
import { withOwner } from '../support/doors.ts';
import { readDomainNames } from '../support/glossary.ts';
import { compareLists, findToolNameViolations, findUncoveredOperations } from '../support/operation-rules.ts';
import { crmScenarios } from './crm-scenarios.ts';
import { workScenarios } from './work-scenarios.ts';
import { scenarios } from './scenarios.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const terms = readDomainNames(join(root, 'GLOSSARY.md'));
const subject = { kind: 'engagement', id: 'eng-001' };

const countEvents: Operation = {
  name: 'count_events',
  description: 'Returns the current version of one subject. Use when you only need to know how far a subject has got.',
  inputSchema: { type: 'object', properties: { subject: { type: 'object' } }, required: ['subject'] },
  run: (core, input) => {
    const read = core.store.read((input as { subject: { kind: never; id: never } }).subject);
    return { status: 'ok', events: [], version: read.version };
  },
};

const extended = [...operations, countEvents];

describe('adding an operation extends both doors in one step (US6)', () => {
  test('both doors expose it with no door code, and call it the same way', async () => {
    await withOwner(
      async ({ http, mcp }) => {
        const expected = describeOperation(countEvents);
        expect((await http.list()).find((entry) => entry.name === 'count_events')).toEqual(expected);
        expect((await mcp.list()).find((entry) => entry.name === 'count_events')).toEqual(expected);
        const viaHttp = await http.call('count_events', { subject });
        expect(viaHttp).toEqual({ status: 'ok', events: [], version: 0 });
        expect(await mcp.call('count_events', { subject })).toEqual(viaHttp);
      },
      { operations: extended },
    );
  });

  test('the machine-readable descriptions of the two doors agree', async () => {
    await withOwner(async ({ http, mcp }) => {
      expect(compareLists(await http.list(), await mcp.list())).toEqual([]);
    }, { operations: extended });
  });

  test('an operation with no scenario fails the coverage rule by name', () => {
    expect(findUncoveredOperations(extended, [...scenarios, ...crmScenarios, ...workScenarios])).toEqual(['count_events']);
  });

  test('an operation with a bad name fails the tool-name rule by name', () => {
    const bad = { name: 'read_widgets', description: 'Reads widgets. Use when you have them.' };
    expect(findToolNameViolations([...extended, bad], terms)).toEqual(['read_widgets']);
  });

  test('an operation missing on one door fails the comparison, naming the door', async () => {
    await withOwner(
      async ({ http }) => {
        await withOwner(async ({ mcp }) => {
          expect(compareLists(await http.list(), await mcp.list())).toEqual(['operation count_events missing on door mcp']);
        });
      },
      { operations: extended },
    );
  });
});
