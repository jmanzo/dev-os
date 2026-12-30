import { readFileSync, renameSync, writeFileSync } from 'node:fs';

export type PullRecord = { name: string; sha256: string; pulledAt: string };
export type NotPulledAlert = { kind: 'backup_not_pulled'; lastPulled: string | null };

const dayMs = 86_400_000;
const allowedDays = 2;

function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / dayMs;
}

export function readPulls(path: string): PullRecord | null {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return null;
  }
  try {
    const parsed = JSON.parse(text) as Partial<PullRecord>;
    return typeof parsed.name === 'string' && typeof parsed.sha256 === 'string' && typeof parsed.pulledAt === 'string'
      ? { name: parsed.name, sha256: parsed.sha256, pulledAt: parsed.pulledAt }
      : null;
  } catch {
    return null;
  }
}

export function writePulls(path: string, record: PullRecord): void {
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(record)}\n`);
  renameSync(temporary, path);
}

export function notPulled(input: { lastPulled: string | null; oldestBackup: string | null; today: string; required: boolean }): NotPulledAlert | null {
  if (!input.required) return null;
  const since = input.lastPulled ?? input.oldestBackup;
  if (since === null) return null;
  return dayNumber(input.today) - dayNumber(since) >= allowedDays ? { kind: 'backup_not_pulled', lastPulled: input.lastPulled } : null;
}
