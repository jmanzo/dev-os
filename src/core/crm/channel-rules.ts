export type ChannelOwner = 'contact' | 'engagement';

export type ChannelValue = { name: string; value: string };

export type ChannelAddedProblem = { field: 'name' | 'value'; rule: 'duplicate_channel' | 'main_channel_exists' };

export function channelAddedProblem(owner: ChannelOwner, existing: readonly ChannelValue[], added: ChannelValue): ChannelAddedProblem | undefined {
  if (existing.some((channel) => channel.name === added.name && channel.value === added.value)) return { field: 'value', rule: 'duplicate_channel' };
  if (owner === 'engagement' && existing.length > 0) return { field: 'name', rule: 'main_channel_exists' };
  return undefined;
}
