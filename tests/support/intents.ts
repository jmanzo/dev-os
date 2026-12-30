import { timeZone } from '../../src/server/config.ts';
import { operations, placeholderProcedures, runOperation } from '../../src/server/operations.ts';
import type { OperationResult } from '../../src/server/operations.ts';
import type { CrmStore } from './crm-store.ts';

export type IntentClock = { now: () => Date };

export function callIntent(
  crmStore: Pick<CrmStore, 'store' | 'db' | 'logRejection'> & Partial<{ clock: IntentClock }>,
  name: string,
  input: unknown,
  options: Partial<IntentClock> = {},
): OperationResult {
  const now = options.now ?? crmStore.clock?.now ?? (() => new Date());
  return runOperation(
    { core: { store: crmStore.store, db: crmStore.db, now, timeZone, procedures: placeholderProcedures }, operations, logRejection: crmStore.logRejection },
    name,
    input,
  );
}

export function accepted<T extends OperationResult>(result: T): Extract<T, { status: 'accepted'; version: number }> {
  if (result.status !== 'accepted' || !('version' in result)) throw new Error(`expected accepted, got ${JSON.stringify(result)}`);
  return result as Extract<T, { status: 'accepted'; version: number }>;
}

export function acceptedBatch<T extends OperationResult>(result: T): Extract<T, { status: 'accepted'; versions: unknown }> {
  if (result.status !== 'accepted' || !('versions' in result)) throw new Error(`expected an accepted batch, got ${JSON.stringify(result)}`);
  return result as Extract<T, { status: 'accepted'; versions: unknown }>;
}

export function acceptedAny<T extends OperationResult>(result: T): Extract<T, { status: 'accepted' }> {
  if (result.status !== 'accepted') throw new Error(`expected accepted, got ${JSON.stringify(result)}`);
  return result as Extract<T, { status: 'accepted' }>;
}
