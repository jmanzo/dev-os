import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { domainEnums } from '../../../src/core/enums.ts';
import { readDomainNames } from '../../support/glossary.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const names = readDomainNames(join(root, 'GLOSSARY.md'));

function enumsOutsideGlossary(enums: Readonly<Record<string, readonly string[]>>): string[] {
  return Object.entries(enums).flatMap(([name, values]) => [
    ...(names.has(name) ? [] : [name]),
    ...values.filter((value) => !names.has(value)).map((value) => `${name}.${value}`),
  ]);
}

describe('enum names and values are GLOSSARY terms (FR-034)', () => {
  test('the rule bites: an enum that is not a term is reported with its values', () => {
    expect(enumsOutsideGlossary({ deal_status: ['open'] })).toEqual(['deal_status', 'deal_status.open']);
  });

  test('every domain enum and value is a domain name', () => {
    expect(enumsOutsideGlossary(domainEnums)).toEqual([]);
  });
});
