export const hostNames: readonly string[] = [
  'Claude',
  'Anthropic',
  'ChatGPT',
  'OpenAI',
  'GPT',
  'Gemini',
  'Grok',
  'Copilot',
  'Cursor',
  'Muse',
  'Clawbot',
  'WhatsApp',
  'Telegram',
  'Slack',
  'Gmail',
  'Outlook',
  'Google',
  'Notion',
  'Granola',
  'Upwork',
  'Fireflies',
  'Zoom',
  'Teams',
  'n8n',
];

function escaped(name: string): string {
  return name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function findHostNames(text: string): string[] {
  return hostNames.filter((name) => new RegExp(`\\b${escaped(name)}\\b`, 'i').test(text));
}
