import { describe, expect } from 'vitest';
import { test } from '../../support/event-store-fixture.ts';

describe('the public surface (US1-1, US6-4, FR-005, FR-025)', () => {
  test('the store has exactly append, appendBatch, appendSteps and read', ({ eventStore }) => {
    expect(Object.keys(eventStore.store).sort()).toEqual(['append', 'appendBatch', 'appendSteps', 'read']);
  });

  test('the module exports only what the contract lists', async () => {
    const exports = Object.keys(await import('../../../src/core/events/index.ts'));
    expect([...exports].sort()).toEqual(['createEventStore', 'jsonLinesLog', 'shippedEventTypes']);
  });

  test('nothing is named like an edit or a read of everything', async ({ eventStore }) => {
    const names = [...Object.keys(await import('../../../src/core/events/index.ts')), ...Object.keys(eventStore.store)];
    for (const name of names) {
      expect(name, name).not.toMatch(/update|delete|remove|edit|all/i);
    }
  });
});
