import { crmEventTypes } from '../crm/event-types.ts';
import { leadEventTypes } from '../lead/event-types.ts';
import { moneyEventTypes } from '../money/event-types.ts';
import { workEventTypes } from '../work/event-types.ts';
import type { EventType } from './event-type.ts';

export const eventVoided: EventType = {
  name: 'event_voided',
  subjectKinds: ['engagement', 'organization', 'contact', 'source'],
  fields: { reason: { kind: 'text', optional: false } },
};

export const shippedEventTypes: readonly EventType[] = [eventVoided, ...crmEventTypes, ...workEventTypes, ...moneyEventTypes, ...leadEventTypes];
