import { describe, expect, test } from 'vitest';
import { channelAddedProblem } from '../../../src/core/crm/channel-rules.ts';

const slack = { name: 'Slack', value: 'harbor workspace' };
const gmail = { name: 'Gmail', value: 'orders inbox' };

describe('channelAddedProblem', () => {
  test('the first engagement channel is accepted', () => {
    expect(channelAddedProblem('engagement', [], slack)).toBeUndefined();
  });

  test('a second engagement channel is main_channel_exists', () => {
    expect(channelAddedProblem('engagement', [slack], gmail)).toEqual({ field: 'name', rule: 'main_channel_exists' });
  });

  test('a repeated engagement channel is duplicate_channel, checked first', () => {
    expect(channelAddedProblem('engagement', [slack], { ...slack })).toEqual({ field: 'value', rule: 'duplicate_channel' });
  });

  test('a contact may have another channel', () => {
    expect(channelAddedProblem('contact', [slack], gmail)).toBeUndefined();
  });

  test('a repeated contact channel is duplicate_channel', () => {
    expect(channelAddedProblem('contact', [gmail], { ...gmail })).toEqual({ field: 'value', rule: 'duplicate_channel' });
  });

  test('a contact channel with the same name and another value is accepted', () => {
    expect(channelAddedProblem('contact', [gmail], { name: 'Gmail', value: 'other inbox' })).toBeUndefined();
  });
});
