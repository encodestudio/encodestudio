-- Id of the lead on the platform it came from (e.g. "meta:<leadgen id>"), so a lead
-- that Meta delivers more than once is stored once.
ALTER TABLE contact_lead ADD COLUMN external_id TEXT NULL;
CREATE UNIQUE INDEX idx_lead_external ON contact_lead (external_id) WHERE external_id IS NOT NULL;
