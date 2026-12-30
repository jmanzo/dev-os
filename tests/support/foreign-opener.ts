import Database from 'better-sqlite3';

const [path, action] = process.argv.slice(2);

function codeOf(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error ? String((error).code) : String(error);
}

try {
  const db = new Database(path ?? '', { timeout: 200 });
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  if (action === 'write') {
    db.prepare(
      "INSERT INTO event (subject_kind, subject_id, event_type, data, stored_at, idempotency_key, write_fingerprint) VALUES ('engagement', 'eng-foreign', 'event_voided', '{}', 'now', 'k-foreign', 'x')",
    ).run();
    console.log(JSON.stringify({ ok: true }));
  } else {
    const row = db.prepare<[], { count: number }>('SELECT count(*) AS count FROM event').get();
    console.log(JSON.stringify({ ok: true, count: row?.count }));
  }
  db.close();
} catch (error) {
  console.log(JSON.stringify({ ok: false, code: codeOf(error) }));
}
