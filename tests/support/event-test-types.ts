import type { EventType } from '../../src/core/events/event-type.ts';

export const testEventTypes: readonly EventType[] = [
  {
    name: 'test_noted',
    subjectKinds: ['engagement', 'contact'],
    fields: { note: { kind: 'text', optional: false }, count: { kind: 'integer', optional: true } },
  },
  {
    name: 'test_flagged',
    subjectKinds: ['engagement'],
    fields: { flag: { kind: 'boolean', optional: false }, at: { kind: 'timestamp', optional: true } },
  },
  { name: 'test_failing', subjectKinds: ['engagement'], fields: {} },
  { name: 'test_created', subjectKinds: ['contact'], fields: { note: { kind: 'text', optional: false } } },
];
