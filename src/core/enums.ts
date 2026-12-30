import { crmEnumFields, crmEnums } from './crm/enums.ts';
import { subjectKinds } from './events/subject.ts';
import { workEnums } from './work/enums.ts';

export type EnumValues = Readonly<Record<string, readonly string[]>>;

export const domainEnums: EnumValues = { subject_kind: subjectKinds, ...crmEnums, ...workEnums };

export const domainEnumFields: Readonly<Record<string, string>> = crmEnumFields;
