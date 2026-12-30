import type Database from 'better-sqlite3';

type Row = { sequence: number; event_type: string; data: string; idempotency_key: string };

export function checkCloseHasLogEntry(db: Database.Database): number[] {
  const rows = db.prepare<[], Row>('SELECT sequence, event_type, data, idempotency_key FROM event ORDER BY sequence').all();
  const bySequence = new Map(rows.map((row) => [row.sequence, row]));
  const taskOf = (row: Row): unknown => (JSON.parse(row.data) as Record<string, unknown>).taskId;
  return rows
    .filter((row) => row.event_type === 'task_closed' || row.event_type === 'task_dropped')
    .filter((row) => {
      const next = bySequence.get(row.sequence + 1);
      return next?.event_type !== 'log_entry_added' || taskOf(next) !== taskOf(row) || next.idempotency_key !== row.idempotency_key;
    })
    .map((row) => row.sequence);
}
