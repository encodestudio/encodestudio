-- Website checks for prospects (src/sites.js). prospect.status gains two values:
-- 'checking' (lists a website that hasn't been looked at yet) and 'skipped' (it's fine, or
-- couldn't be checked).
ALTER TABLE prospect ADD COLUMN website TEXT NOT NULL DEFAULT '';
ALTER TABLE prospect ADD COLUMN site_state TEXT NOT NULL DEFAULT '';    -- '', none, weak, good, unclear
ALTER TABLE prospect ADD COLUMN site_issues TEXT NOT NULL DEFAULT '[]'; -- codes, see lib/prospectMessage.js
ALTER TABLE prospect ADD COLUMN check_tries INTEGER NOT NULL DEFAULT 0;
ALTER TABLE prospect ADD COLUMN checked_at TEXT NULL;
CREATE INDEX idx_prospect_unchecked ON prospect (score) WHERE checked_at IS NULL;
