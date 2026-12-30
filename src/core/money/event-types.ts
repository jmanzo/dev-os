import type { EventType, Field } from '../events/event-type.ts';
import { maxCents } from './amounts.ts';

const text: Field = { kind: 'text', optional: false };
const date: Field = { kind: 'date', optional: false };
const flag: Field = { kind: 'boolean', optional: true };
const cents: Field = { kind: 'integer', optional: false, min: 1, max: maxCents };
const optionalCents: Field = { kind: 'integer', optional: true, min: 1, max: maxCents };

export const moneyEventTypes: readonly EventType[] = [
  {
    name: 'spend_added',
    subjectKinds: ['source'],
    fields: { date, amountCents: cents, source: text, description: text, confirmNewSource: flag },
  },
  {
    name: 'payment_added',
    subjectKinds: ['engagement'],
    fields: { date, netCents: cents, grossCents: optionalCents },
  },
];
