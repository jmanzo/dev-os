import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import type { OperationResult } from '../../src/server/operations.ts';
import { withOwner } from '../support/doors.ts';
import type { WithOwnerOptions } from '../support/doors.ts';
import type { DoorClient } from '../support/doors.ts';
import { resolveLater } from './scenario.ts';
import type { Results, Scenario, ScenarioContext } from './scenario.ts';
import { makeWorkFolder } from '../support/work-folder.ts';
import { crmDomain } from '../../src/core/crm/index.ts';
import { shippedEventTypes } from '../../src/core/events/index.ts';
import type { OwnerOptions } from '../../src/server/owner.ts';
import { crmScenarios } from './crm-scenarios.ts';
import { scenarios } from './scenarios.ts';
import { workScenarios } from './work-scenarios.ts';

function normalize(value: unknown, scenario: Scenario): unknown {
  return JSON.parse(JSON.stringify(value), (key, inner: unknown) => {
    if (key === 'storedAt' || key === 'waitingSince' || key === 'lastChecked') return inner === null ? null : '<time>';
    if (scenario.folder === true && key === 'folder' && typeof inner === 'string') return '<folder>';
    return inner;
  });
}

type Clock = { current: string | undefined };

async function run(door: DoorClient, scenario: Scenario, clock: Clock): Promise<OperationResult[]> {
  const made = scenario.folder === true ? makeWorkFolder() : undefined;
  try {
    return await runIn(door, scenario, { folder: made?.folder ?? '' }, clock);
  } finally {
    made?.cleanup();
  }
}

async function runIn(door: DoorClient, scenario: Scenario, context: ScenarioContext, clock: Clock): Promise<OperationResult[]> {
  const results: Record<string, OperationResult> = {};
  const all: OperationResult[] = [];
  for (const [index, step] of scenario.steps.entries()) {
    if (step.at !== undefined) clock.current = step.at;
    let result: OperationResult;
    try {
      result = await door.call(step.call, resolveLater(step.input, results as Results, context));
      expect(result).toMatchObject(resolveLater(step.expect, results as Results, context));
    } catch (error) {
      throw new Error(
        `scenario "${scenario.name}", step ${String(index)}, door ${door.door}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (step.as !== undefined) results[step.as] = result;
    all.push(result);
  }
  return all;
}

function ownerOptions(scenario: Scenario, blocked: string | undefined, current: Clock): WithOwnerOptions {
  const clock = scenario.now === undefined ? {} : { now: () => new Date(current.current ?? '') };
  const backup = blocked === undefined ? {} : { backupDir: blocked };
  const options: OwnerOptions = scenario.domain === 'crm' ? { domain: crmDomain, registry: shippedEventTypes, ...clock } : clock;
  return { ...options, ...backup };
}

function blockedBackupDir(scenario: Scenario): { path: string | undefined; cleanup(): void } {
  if (scenario.backupBlocked !== true) return { path: undefined, cleanup: () => undefined };
  const dir = mkdtempSync(join(tmpdir(), 'devos-test-'));
  const path = join(dir, 'backups');
  writeFileSync(path, 'a file sits here');
  return { path, cleanup: () => { rmSync(dir, { recursive: true, force: true }); } };
}

describe('both doors give the same results (FR-009, SC-001)', () => {
  test.each([...scenarios, ...crmScenarios, ...workScenarios].map((scenario) => [scenario.name, scenario] as const))('%s', async (_name, scenario) => {
    const blocked = blockedBackupDir(scenario);
    try {
      const httpClock: Clock = { current: scenario.now };
      const http = await withOwner((doors) => run(doors.http, scenario, httpClock), ownerOptions(scenario, blocked.path, httpClock));
      const mcpClock: Clock = { current: scenario.now };
      const mcp = await withOwner((doors) => run(doors.mcp, scenario, mcpClock), ownerOptions(scenario, blocked.path, mcpClock));
      expect(normalize(mcp, scenario)).toEqual(normalize(http, scenario));
    } finally {
      blocked.cleanup();
    }
  });
});
