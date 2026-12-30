CREATE TABLE organization (
  id TEXT PRIMARY KEY,
  created_by INTEGER NOT NULL UNIQUE REFERENCES event (sequence),
  name TEXT NOT NULL
);

CREATE TABLE contact (
  id TEXT PRIMARY KEY,
  created_by INTEGER NOT NULL UNIQUE REFERENCES event (sequence),
  organization_id TEXT NOT NULL REFERENCES organization (id),
  name TEXT NOT NULL
);

CREATE TABLE engagement (
  id TEXT PRIMARY KEY,
  created_by INTEGER NOT NULL UNIQUE REFERENCES event (sequence),
  organization_id TEXT NOT NULL REFERENCES organization (id),
  name TEXT NOT NULL,
  engagement_type TEXT NOT NULL CHECK (engagement_type IN ('scoped', 'ongoing')),
  stage TEXT NOT NULL CHECK (stage IN ('identified', 'contacted', 'conversation', 'proposal', 'active', 'waiting', 'paused')),
  service_line TEXT NULL,
  source TEXT NULL,
  earlier_engagement_id TEXT NULL REFERENCES engagement (id)
);

CREATE TABLE engagement_contact (
  id TEXT PRIMARY KEY,
  created_by INTEGER NOT NULL UNIQUE REFERENCES event (sequence),
  engagement_id TEXT NOT NULL REFERENCES engagement (id),
  contact_id TEXT NOT NULL REFERENCES contact (id),
  engagement_role TEXT NOT NULL CHECK (engagement_role IN ('client', 'collaborator', 'third_party'))
);

CREATE TABLE channel (
  id TEXT PRIMARY KEY,
  created_by INTEGER NOT NULL UNIQUE REFERENCES event (sequence),
  contact_id TEXT NULL REFERENCES contact (id),
  engagement_id TEXT NULL REFERENCES engagement (id),
  name TEXT NOT NULL,
  value TEXT NOT NULL,
  CHECK ((contact_id IS NULL) <> (engagement_id IS NULL))
);

CREATE INDEX contact_organization ON contact (organization_id);
CREATE INDEX engagement_organization ON engagement (organization_id);
CREATE INDEX engagement_earlier_engagement ON engagement (earlier_engagement_id);
CREATE INDEX engagement_contact_engagement ON engagement_contact (engagement_id);
CREATE INDEX engagement_contact_contact ON engagement_contact (contact_id);
CREATE INDEX channel_contact ON channel (contact_id);
CREATE INDEX channel_engagement ON channel (engagement_id);
CREATE INDEX event_contact_organization ON event (json_extract(data, '$.organizationId')) WHERE event_type = 'contact_changed';

CREATE TRIGGER organization_no_update BEFORE UPDATE ON organization
BEGIN
  SELECT RAISE(ABORT, 'organization is append-only');
END;

CREATE TRIGGER organization_no_delete BEFORE DELETE ON organization
BEGIN
  SELECT RAISE(ABORT, 'organization is append-only');
END;

CREATE TRIGGER organization_no_replace BEFORE INSERT ON organization
WHEN EXISTS (SELECT 1 FROM organization WHERE id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'organization is append-only');
END;

CREATE TRIGGER contact_no_update BEFORE UPDATE ON contact
BEGIN
  SELECT RAISE(ABORT, 'contact is append-only');
END;

CREATE TRIGGER contact_no_delete BEFORE DELETE ON contact
BEGIN
  SELECT RAISE(ABORT, 'contact is append-only');
END;

CREATE TRIGGER contact_no_replace BEFORE INSERT ON contact
WHEN EXISTS (SELECT 1 FROM contact WHERE id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'contact is append-only');
END;

CREATE TRIGGER engagement_no_update BEFORE UPDATE ON engagement
BEGIN
  SELECT RAISE(ABORT, 'engagement is append-only');
END;

CREATE TRIGGER engagement_no_delete BEFORE DELETE ON engagement
BEGIN
  SELECT RAISE(ABORT, 'engagement is append-only');
END;

CREATE TRIGGER engagement_no_replace BEFORE INSERT ON engagement
WHEN EXISTS (SELECT 1 FROM engagement WHERE id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'engagement is append-only');
END;

CREATE TRIGGER engagement_contact_no_update BEFORE UPDATE ON engagement_contact
BEGIN
  SELECT RAISE(ABORT, 'engagement_contact is append-only');
END;

CREATE TRIGGER engagement_contact_no_delete BEFORE DELETE ON engagement_contact
BEGIN
  SELECT RAISE(ABORT, 'engagement_contact is append-only');
END;

CREATE TRIGGER engagement_contact_no_replace BEFORE INSERT ON engagement_contact
WHEN EXISTS (SELECT 1 FROM engagement_contact WHERE id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'engagement_contact is append-only');
END;

CREATE TRIGGER channel_no_update BEFORE UPDATE ON channel
BEGIN
  SELECT RAISE(ABORT, 'channel is append-only');
END;

CREATE TRIGGER channel_no_delete BEFORE DELETE ON channel
BEGIN
  SELECT RAISE(ABORT, 'channel is append-only');
END;

CREATE TRIGGER channel_no_replace BEFORE INSERT ON channel
WHEN EXISTS (SELECT 1 FROM channel WHERE id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'channel is append-only');
END;
