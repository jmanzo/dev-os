import { describe, expect, test } from 'vitest';
import { domainEnums } from '../../../src/core/enums.ts';
import { shippedEventTypes } from '../../../src/core/events/shipped-event-types.ts';
import { appendEventsInputSchema } from '../../../src/server/input-schema.ts';

type Branch = {
  properties: { type: { const: string }; data: { properties: Record<string, Record<string, unknown>>; required: string[]; additionalProperties: boolean }; voids?: unknown };
};

const schema = appendEventsInputSchema(shippedEventTypes, domainEnums) as {
  properties: { subject: { required: string[] }; events: { items: { oneOf: Branch[] } } };
};
const branches = schema.properties.events.items.oneOf;
const branch = (name: string) => branches.find((candidate) => candidate.properties.type.const === name);

describe('append_events input schema is generated from the registry', () => {
  test('one branch per shipped type, in order', () => {
    expect(branches.map((candidate) => candidate.properties.type.const)).toEqual(shippedEventTypes.map((type) => type.name));
    expect(branches).toHaveLength(44);
  });

  test('data lists the fields, required ones, and no others', () => {
    expect(branch('contact_created')?.properties.data).toEqual({
      type: 'object',
      properties: { organizationId: { type: 'string' }, name: { type: 'string' } },
      required: ['organizationId', 'name'],
      additionalProperties: false,
    });
    expect(branch('contact_changed')?.properties.data.required).toEqual([]);
  });

  test('enum-valued fields carry their values and confirmation flags are booleans', () => {
    expect(branch('stage_changed')?.properties.data.properties.stage).toEqual({ type: 'string', enum: domainEnums.stage });
    expect(branch('engagement_closed')?.properties.data.properties.closeReason).toEqual({ type: 'string', enum: domainEnums.close_reason });
    expect(branch('contact_linked')?.properties.data.properties.engagementRole).toEqual({ type: 'string', enum: domainEnums.engagement_role });
    expect(branch('engagement_created')?.properties.data.properties.engagementType).toEqual({ type: 'string', enum: domainEnums.engagement_type });
    expect(branch('engagement_created')?.properties.data.properties.confirmNewSource).toEqual({ type: 'boolean' });
    expect(branch('channel_added')?.properties.data.properties.confirmNew).toEqual({ type: 'boolean' });
  });

  test('only event_voided has voids, and the subject needs only its kind', () => {
    expect(branches.filter((candidate) => candidate.properties.voids !== undefined).map((candidate) => candidate.properties.type.const)).toEqual([
      'event_voided',
    ]);
    expect(schema.properties.subject.required).toEqual(['kind']);
  });
});
