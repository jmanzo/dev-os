import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { operations } from '../../../src/server/operations.ts';
import { findToolNameViolations } from '../../support/operation-rules.ts';
import { readDomainNames } from '../../support/glossary.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const terms = readDomainNames(join(root, 'GLOSSARY.md'));
const described = 'Does a thing. Use when you need it.';

describe('tool names (FR-016)', () => {
  test('a name that is not lower snake case, or whose noun is not a term, is reported by name', () => {
    const seeded = ['Append_Events', 'appendevents', 'append_widgets', 'append_events_now', 'brief'].map((name) => ({
      name,
      description: described,
    }));
    expect(findToolNameViolations(seeded, terms)).toEqual([
      'Append_Events',
      'appendevents',
      'append_widgets',
      'append_events_now',
      'brief',
    ]);
  });

  test('a term, or a term plus a plural s, passes', () => {
    const seeded = ['append_events', 'read_events', 'read_event_type', 'read_subjects', 'standup', 'engagement_brief'].map((name) => ({
      name,
      description: described,
    }));
    expect(findToolNameViolations(seeded, terms)).toEqual([]);
  });

  test('a description with no "Use when" clause, or an empty one, is reported by name', () => {
    expect(
      findToolNameViolations(
        [
          { name: 'read_events', description: 'Reads events.' },
          { name: 'append_events', description: 'Appends. Use when' },
          { name: 'read_subjects', description: '' },
        ],
        terms,
      ),
    ).toEqual(['read_events', 'append_events', 'read_subjects']);
  });

  test('the real operation list passes', () => {
    expect(findToolNameViolations(operations, terms)).toEqual([]);
  });
});
