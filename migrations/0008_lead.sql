CREATE TABLE lead (
  id TEXT PRIMARY KEY,
  created_by INTEGER NOT NULL UNIQUE REFERENCES event (sequence),
  organization_id TEXT NOT NULL REFERENCES organization (id),
  service_line TEXT NOT NULL,
  source TEXT NOT NULL
);

CREATE INDEX lead_organization ON lead (organization_id);

CREATE TRIGGER lead_no_update BEFORE UPDATE ON lead
BEGIN
  SELECT RAISE(ABORT, 'lead is append-only');
END;

CREATE TRIGGER lead_no_delete BEFORE DELETE ON lead
BEGIN
  SELECT RAISE(ABORT, 'lead is append-only');
END;

CREATE TRIGGER lead_no_replace BEFORE INSERT ON lead
WHEN EXISTS (SELECT 1 FROM lead WHERE id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'lead is append-only');
END;
