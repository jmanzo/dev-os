import { appendFileSync } from 'node:fs';

export type RejectionEntry = {
  time: string;
  reason: string;
  detail: string | null;
  subject: { kind: string; id: string } | null;
  eventTypes: string[];
  idempotencyKey: string | null;
};

export function jsonLinesLog(path: string): (entry: RejectionEntry) => void {
  return (entry) => {
    try {
      appendFileSync(path, JSON.stringify(entry) + '\n');
    } catch (error) {
      console.error(`could not write the rejection log ${path}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
}
