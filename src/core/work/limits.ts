export const textLimits: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  note_added: { text: 280 },
  log_entry_added: { text: 600 },
  task_added: { title: 120 },
  task_changed: { title: 120 },
  document_added: { title: 120, path: 500 },
  document_changed: { title: 120 },
  channel_added: { accessHint: 120 },
  access_hint_set: { accessHint: 120 },
  engagement_created: { folder: 500 },
  engagement_changed: { folder: 500 },
  spend_added: { source: 60, description: 120 },
  website_set: { website: 200 },
};

export const clearableFields: Readonly<Record<string, readonly string[]>> = {
  website_set: ['website'],
};

export type TextProblem = 'empty' | `too_long: ${number}`;

export function normalizeText(value: string): string {
  return value.normalize('NFC').trim();
}

export function codePoints(value: string): number {
  return Array.from(value).length;
}

export function checkText(value: string, limit: number): TextProblem | undefined {
  const normalized = normalizeText(value);
  if (normalized === '') return 'empty';
  return codePoints(normalized) > limit ? (`too_long: ${String(limit)}` as TextProblem) : undefined;
}
