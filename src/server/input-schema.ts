import { domainEnumFields } from '../core/enums.ts';
import type { EnumValues } from '../core/enums.ts';
import type { EventType, Field, FieldKind } from '../core/events/index.ts';

type JsonSchema = Record<string, unknown>;

const jsonTypes: Readonly<Record<FieldKind, JsonSchema>> = {
  text: { type: 'string' },
  integer: { type: 'integer' },
  boolean: { type: 'boolean' },
  timestamp: { type: 'string', format: 'date-time' },
  date: { type: 'string', format: 'date' },
};

function fieldSchema(name: string, field: Field, enums: EnumValues): JsonSchema {
  const enumName = domainEnumFields[name];
  const values = enumName === undefined ? undefined : enums[enumName];
  const typed = field.nullable === true ? { ...jsonTypes[field.kind], type: [jsonTypes[field.kind].type, 'null'] } : jsonTypes[field.kind];
  const base = field.min !== undefined && field.max !== undefined ? { ...typed, minimum: field.min, maximum: field.max } : typed;
  return values === undefined ? base : { ...base, enum: values };
}

function branch(type: EventType, enums: EnumValues): JsonSchema {
  const fields = Object.entries(type.fields);
  return {
    type: 'object',
    properties: {
      type: { const: type.name },
      data: {
        type: 'object',
        properties: Object.fromEntries(fields.map(([name, field]) => [name, fieldSchema(name, field, enums)])),
        required: fields.filter(([, field]) => !field.optional).map(([name]) => name),
        additionalProperties: false,
      },
      ...(type.name === 'event_voided' ? { voids: { type: 'integer', minimum: 1 } } : {}),
    },
    required: type.name === 'event_voided' ? ['type', 'data', 'voids'] : ['type', 'data'],
    additionalProperties: false,
  };
}

export function appendEventsInputSchema(
  registry: readonly EventType[],
  enums: EnumValues,
): JsonSchema {
  return {
    type: 'object',
    properties: {
      subject: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: enums.subject_kind },
          id: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,64}$' },
        },
        required: ['kind'],
      },
      version: { type: 'integer', minimum: 0 },
      idempotencyKey: { type: 'string', minLength: 1, maxLength: 128 },
      events: { type: 'array', minItems: 1, maxItems: 100, items: { oneOf: registry.map((type) => branch(type, enums)) } },
    },
    required: ['subject', 'version', 'idempotencyKey', 'events'],
  };
}
