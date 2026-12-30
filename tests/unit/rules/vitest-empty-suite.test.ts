import { describe, expect, test } from 'vitest';
import integrationConfig from '../../../vitest.integration.config.ts';
import unitConfig from '../../../vitest.unit.config.ts';

type ConfigLike = { test?: { passWithNoTests?: boolean } };

function findPassWithNoTests(configs: Record<string, ConfigLike>): string[] {
  return Object.entries(configs)
    .filter(([, config]) => config.test?.passWithNoTests === true)
    .map(([name]) => name);
}

describe('empty suites fail (FR-006)', () => {
  test('neither Vitest config passes with no tests', () => {
    expect(
      findPassWithNoTests({
        'vitest.unit.config.ts': unitConfig,
        'vitest.integration.config.ts': integrationConfig,
      }),
    ).toEqual([]);
  });

  test('the guard names a config that does', () => {
    expect(findPassWithNoTests({ 'seeded.config.ts': { test: { passWithNoTests: true } } })).toEqual([
      'seeded.config.ts',
    ]);
  });
});
