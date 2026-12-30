import type { Scenario } from '../parity/scenario.ts';

type Named = { name: string };
type Described = { name: string; description: string };
type Listed = { name: string; description: string; inputSchema: unknown };

const nameShape = /^[a-z]+(?:_[a-z]+)+$/;
const snakeCase = /^[a-z]+(?:_[a-z]+)*$/;
const useWhen = /\bUse when\s+\S/;

function nounIsTerm(noun: string, terms: ReadonlySet<string>): boolean {
  return terms.has(noun) || (noun.endsWith('s') && terms.has(noun.slice(0, -1)));
}

export function findToolNameViolations(operations: readonly Described[], terms: ReadonlySet<string>): string[] {
  return operations
    .filter((operation) => {
      if (!useWhen.test(operation.description)) return true;
      if (snakeCase.test(operation.name) && terms.has(operation.name)) return false;
      if (!nameShape.test(operation.name)) return true;
      const noun = operation.name.slice(operation.name.indexOf('_') + 1);
      return !nounIsTerm(noun, terms);
    })
    .map((operation) => operation.name);
}

export function findUncoveredOperations(operations: readonly Named[], scenarios: readonly Scenario[]): string[] {
  const called = new Set(scenarios.flatMap((scenario) => scenario.steps.map((step) => step.call)));
  return operations.filter((operation) => !called.has(operation.name)).map((operation) => operation.name);
}

export function compareLists(httpList: readonly Listed[], mcpList: readonly Listed[]): string[] {
  const problems: string[] = [];
  const byName = (list: readonly Listed[]) => new Map(list.map((entry) => [entry.name, entry]));
  const http = byName(httpList);
  const mcp = byName(mcpList);
  for (const name of new Set([...http.keys(), ...mcp.keys()])) {
    const onHttp = http.get(name);
    const onMcp = mcp.get(name);
    if (!onHttp) problems.push(`operation ${name} missing on door http`);
    else if (!onMcp) problems.push(`operation ${name} missing on door mcp`);
    else {
      if (onHttp.description !== onMcp.description) problems.push(`operation ${name} differs on description`);
      if (JSON.stringify(onHttp.inputSchema) !== JSON.stringify(onMcp.inputSchema)) {
        problems.push(`operation ${name} differs on inputSchema`);
      }
    }
  }
  return problems;
}
