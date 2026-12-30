export const crmEnums = {
  stage: ['identified', 'contacted', 'conversation', 'proposal', 'active', 'waiting', 'paused', 'closed'],
  close_reason: ['completed', 'lost', 'disqualified', 'no_response'],
  engagement_type: ['scoped', 'ongoing'],
  engagement_role: ['client', 'collaborator', 'third_party'],
} as const;

export const crmEnumFields: Readonly<Record<string, string>> = {
  stage: 'stage',
  closeReason: 'close_reason',
  engagementType: 'engagement_type',
  engagementRole: 'engagement_role',
  noteKind: 'note_kind',
};

export type Stage = (typeof crmEnums.stage)[number];
export type CloseReason = (typeof crmEnums.close_reason)[number];
export type EngagementType = (typeof crmEnums.engagement_type)[number];
export type EngagementRole = (typeof crmEnums.engagement_role)[number];

export const openStages: readonly Exclude<Stage, 'closed'>[] = crmEnums.stage.filter(
  (stage): stage is Exclude<Stage, 'closed'> => stage !== 'closed',
);
