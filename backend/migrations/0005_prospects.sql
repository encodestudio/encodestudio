-- Businesses found on OpenStreetMap that may need a website. They stay out of
-- contact_lead (and its pipeline and analytics) until someone approves them.
CREATE TABLE prospect (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  osm_id          TEXT    NOT NULL UNIQUE,              -- "node/123"
  name            TEXT    NOT NULL COLLATE NOCASE,
  area            TEXT    NOT NULL,
  category        TEXT    NOT NULL,
  kind            TEXT    NOT NULL DEFAULT '',          -- "Dentist"
  phone           TEXT    NOT NULL DEFAULT '',
  phone_key       TEXT    NOT NULL DEFAULT '',          -- last 10 digits, to spot repeats
  email           TEXT    NOT NULL DEFAULT '' COLLATE NOCASE,
  address         TEXT    NOT NULL DEFAULT '',
  social_url      TEXT    NOT NULL DEFAULT '',
  score           INTEGER NOT NULL DEFAULT 0,
  score_factors   TEXT    NOT NULL DEFAULT '[]',
  osm_updated_at  TEXT    NULL,
  status          TEXT    NOT NULL DEFAULT 'new',       -- new, approved, rejected
  lead_id         INTEGER NULL REFERENCES contact_lead (id) ON DELETE SET NULL,
  reviewed_by     INTEGER NULL REFERENCES auth_user (id) ON DELETE SET NULL,
  reviewed_at     TEXT    NULL,
  created_at      TEXT    NOT NULL
);
CREATE INDEX idx_prospect_status ON prospect (status, score);
CREATE INDEX idx_prospect_phone ON prospect (phone_key);
CREATE INDEX idx_prospect_lead ON prospect (lead_id);

-- One row per area and category searched, so the daily job takes the stalest next.
CREATE TABLE prospect_search (
  area             TEXT    NOT NULL,
  category         TEXT    NOT NULL,
  last_attempt_at  TEXT    NOT NULL,
  last_success_at  TEXT    NULL,
  added            INTEGER NOT NULL DEFAULT 0,
  error            TEXT    NOT NULL DEFAULT '',
  PRIMARY KEY (area, category)
);
