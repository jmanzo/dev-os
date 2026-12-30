import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import type { EventType } from '../../../src/core/events/event-type.ts';
import { shippedEventTypes } from '../../../src/core/events/shipped-event-types.ts';
import { readDomainNames } from '../../support/glossary.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const names = readDomainNames(join(root, 'GLOSSARY.md'));

function outsideGlossary(registry: readonly EventType[]): string[] {
  return registry.map((type) => type.name).filter((name) => !names.has(name));
}

describe('shipped event types are GLOSSARY terms (FR-026)', () => {
  test('every shipped type name is a domain name', () => {
    expect(outsideGlossary(shippedEventTypes)).toEqual([]);
  });

  test('the rule bites: a type that is not a GLOSSARY term is reported by name', () => {
    const [voided] = shippedEventTypes;
    if (!voided) throw new Error('no shipped types');
    expect(outsideGlossary([{ ...voided, name: 'event_cancelled' }])).toEqual(['event_cancelled']);
  });
});
