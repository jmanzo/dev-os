ALTER TABLE engagement ADD COLUMN folder TEXT NULL;
ALTER TABLE channel ADD COLUMN access_hint TEXT NULL;

CREATE TABLE task (
  id TEXT PRIMARY KEY,
  created_by INTEGER NOT NULL UNIQUE REFERENCES event (sequence),
  engagement_id TEXT NOT NULL REFERENCES engagement (id),
  title TEXT NOT NULL,
  due_date TEXT NULL CHECK (due_date IS NULL OR date(due_date) = due_date),
  deadline INTEGER NOT NULL CHECK (deadline IN (0, 1)),
  waiting_on TEXT NULL REFERENCES contact (id)
);

CREATE TABLE note (
  id TEXT PRIMARY KEY,
  created_by INTEGER NOT NULL UNIQUE REFERENCES event (sequence),
  engagement_id TEXT NOT NULL REFERENCES engagement (id),
  note_kind TEXT NOT NULL CHECK (note_kind IN ('rule', 'decision', 'contract', 'recurring', 'access')),
  text TEXT NOT NULL
);

CREATE TABLE document (
  id TEXT PRIMARY KEY,
  created_by INTEGER NOT NULL UNIQUE REFERENCES event (sequence),
  engagement_id TEXT NOT NULL REFERENCES engagement (id),
  path TEXT NOT NULL,
  title TEXT NOT NULL
);

CREATE INDEX task_engagement ON task (engagement_id);
CREATE INDEX note_engagement ON note (engagement_id);
CREATE INDEX document_engagement ON document (engagement_id);

CREATE TRIGGER task_no_update BEFORE UPDATE ON task
BEGIN
  SELECT RAISE(ABORT, 'task is append-only');
END;

CREATE TRIGGER task_no_delete BEFORE DELETE ON task
BEGIN
  SELECT RAISE(ABORT, 'task is append-only');
END;

CREATE TRIGGER task_no_replace BEFORE INSERT ON task
WHEN EXISTS (SELECT 1 FROM task WHERE id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'task is append-only');
END;

CREATE TRIGGER note_no_update BEFORE UPDATE ON note
BEGIN
  SELECT RAISE(ABORT, 'note is append-only');
END;

CREATE TRIGGER note_no_delete BEFORE DELETE ON note
BEGIN
  SELECT RAISE(ABORT, 'note is append-only');
END;

CREATE TRIGGER note_no_replace BEFORE INSERT ON note
WHEN EXISTS (SELECT 1 FROM note WHERE id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'note is append-only');
END;

CREATE TRIGGER document_no_update BEFORE UPDATE ON document
BEGIN
  SELECT RAISE(ABORT, 'document is append-only');
END;

CREATE TRIGGER document_no_delete BEFORE DELETE ON document
BEGIN
  SELECT RAISE(ABORT, 'document is append-only');
END;

CREATE TRIGGER document_no_replace BEFORE INSERT ON document
WHEN EXISTS (SELECT 1 FROM document WHERE id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'document is append-only');
END;
