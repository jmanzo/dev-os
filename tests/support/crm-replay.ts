import type Database from 'better-sqlite3';
import type { EventStore } from '../../src/core/events/index.ts';
import { timeZone } from '../../src/server/config.ts';
import { operations, placeholderProcedures, runOperation } from '../../src/server/operations.ts';
import type { OperationResult } from '../../src/server/operations.ts';
import { resolveLater } from '../parity/scenario.ts';
import type { Results, Scenario } from '../parity/scenario.ts';
import { makeWorkFolder } from './work-folder.ts';

export function replayScenario(store: EventStore, db: Database.Database, scenario: Scenario): OperationResult[] {
  const context = { core: { store, db, now: () => new Date(), timeZone, procedures: placeholderProcedures }, operations, logRejection: () => undefined };
  const results: Record<string, OperationResult> = {};
  const made = scenario.folder === true ? makeWorkFolder() : undefined;
  try {
    return scenario.steps.map((step) => {
      const result = runOperation(context, step.call, resolveLater(step.input, results as Results, { folder: made?.folder ?? '' }));
      if (step.as !== undefined) results[step.as] = result;
      return result;
    });
  } finally {
    made?.cleanup();
  }
}
