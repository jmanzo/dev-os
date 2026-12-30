import type { Invalid } from './domain.ts';
import type { Accepted, BeforeSteps, EventStore, Step, StepsResult, StoredEvent } from './event-store.ts';

export type Input = Record<string, unknown>;
export type FieldMap = (eventIndex: number | undefined, inner: string | undefined, field: string) => string;
export type PlannedStep = { build: Step; fields: FieldMap };

export type Composed = { ok: true; key: string; steps: PlannedStep[]; before?: BeforeSteps } | { ok: false; rejection: Invalid };
export type ComposedRejection = Exclude<StepsResult, { status: 'accepted' }>;

export function invalid(field: string, rule: string): Invalid {
  return { status: 'rejected', reason: 'invalid', field, rule };
}

export function isRecord(value: unknown): value is Input {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function unknownKey(record: Input, allowed: readonly string[], prefix = ''): Invalid | undefined {
  const key = Object.keys(record).find((candidate) => !allowed.includes(candidate));
  return key === undefined ? undefined : invalid(`${prefix}${key}`, 'not_defined');
}

export function given(record: Input, fields: readonly string[]): Input {
  return Object.fromEntries(fields.filter((field) => record[field] !== undefined).map((field) => [field, record[field]]));
}

export const eventPath = /^events\[(\d+)\](?:\.data(?:\.(\w+))?)?/;

function mapField(fields: FieldMap, field: string): string {
  const match = eventPath.exec(field);
  if (!match) return fields(undefined, undefined, field);
  return fields(Number(match[1]), match[2], field);
}

export function idOf(steps: readonly { events: StoredEvent[] }[], index: number): string | undefined {
  return steps[index]?.events[0]?.subject.id;
}

export function runComposed(store: EventStore, plan: Extract<Composed, { ok: true }>): { ok: true; steps: Accepted[] } | { ok: false; rejection: ComposedRejection } {
  const result = store.appendSteps(plan.key, plan.steps.map((step) => step.build), plan.before);
  if (result.status === 'accepted') return { ok: true, steps: result.steps };
  const { step, ...rest } = result;
  if (rest.reason !== 'invalid') return { ok: false, rejection: rest };
  const planned = step === undefined ? undefined : plan.steps[step];
  const field = rest.field === 'idempotencyKey' || !planned ? rest.field : mapField(planned.fields, rest.field);
  return { ok: false, rejection: { ...rest, field } };
}
