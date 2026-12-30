export type SubjectKind = 'engagement' | 'organization' | 'contact' | 'source';
export type Subject = { kind: SubjectKind; id: string };

export const subjectKinds: readonly SubjectKind[] = ['engagement', 'organization', 'contact', 'source'];

const subjectIdPattern = /^[A-Za-z0-9_-]{1,64}$/;

export function isSubjectKind(value: unknown): value is SubjectKind {
  return typeof value === 'string' && (subjectKinds as readonly string[]).includes(value);
}

export function checkSubjectId(value: unknown): value is string {
  return typeof value === 'string' && subjectIdPattern.test(value);
}
