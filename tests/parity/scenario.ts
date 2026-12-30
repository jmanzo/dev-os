import type { OperationResult } from '../../src/server/operations.ts';

export type Results = Readonly<Record<string, OperationResult>>;
export type ScenarioContext = { folder: string };
export type Later<T> = T | ((results: Results, context: ScenarioContext) => T);

export type Step = {
  call: string;
  input: Later<unknown>;
  expect: Later<Record<string, unknown>>;
  as?: string;
  case?: 'accepted' | 'retry' | 'stale' | 'invalid' | 'limit';
  at?: string;
};

export type Scenario = {
  name: string;
  steps: readonly Step[];
  domain?: 'crm';
  folder?: true;
  now?: string;
  backupBlocked?: true;
};

const noContext: ScenarioContext = { folder: '' };

export function resolveLater<T>(value: Later<T>, results: Results, context: ScenarioContext = noContext): T {
  return typeof value === 'function' ? (value as (results: Results, context: ScenarioContext) => T)(results, context) : value;
}
