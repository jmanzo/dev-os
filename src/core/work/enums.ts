export const workEnums = {
  note_kind: ['rule', 'decision', 'contract', 'recurring', 'access'],
} as const;

export type NoteKind = (typeof workEnums.note_kind)[number];
