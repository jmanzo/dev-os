CREATE TABLE event_rebuilt (
  sequence INTEGER PRIMARY KEY CHECK (sequence > 0),
  subject_kind TEXT NOT NULL CHECK (subject_kind IN ('engagement', 'organization', 'contact', 'source')),
  subject_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data)),
  stored_at TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  write_fingerprint TEXT NOT NULL,
  voids INTEGER NULL REFERENCES event (sequence),
  CHECK ((event_type = 'event_voided') = (voids IS NOT NULL))
);

INSERT INTO event_rebuilt SELECT * FROM event ORDER BY sequence;

DROP TABLE event;

ALTER TABLE event_rebuilt RENAME TO event;

CREATE INDEX event_subject ON event (subject_kind, subject_id, sequence);
CREATE INDEX event_idempotency_key ON event (idempotency_key);
CREATE UNIQUE INDEX event_voids ON event (voids) WHERE voids IS NOT NULL;
CREATE INDEX event_contact_organization ON event (json_extract(data, '$.organizationId')) WHERE event_type = 'contact_changed';

CREATE TRIGGER event_no_update BEFORE UPDATE ON event
BEGIN
  SELECT RAISE(ABORT, 'event is append-only');
END;

CREATE TRIGGER event_no_delete BEFORE DELETE ON event
BEGIN
  SELECT RAISE(ABORT, 'event is append-only');
END;

CREATE TRIGGER event_no_replace BEFORE INSERT ON event
WHEN EXISTS (SELECT 1 FROM event WHERE sequence = NEW.sequence)
  OR (NEW.voids IS NOT NULL AND EXISTS (SELECT 1 FROM event WHERE voids = NEW.voids))
BEGIN
  SELECT RAISE(ABORT, 'event is append-only');
END;

CREATE INDEX event_acquisition ON event (event_type) WHERE event_type IN ('spend_added', 'payment_added', 'contract_date_set');
