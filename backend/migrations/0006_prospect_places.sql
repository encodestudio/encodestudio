-- Places the prospect finder searches. Staff can add any city or district in the world.
CREATE TABLE prospect_area (
  id          TEXT    PRIMARY KEY,                 -- a name for the first six, then "relation/123"
  label       TEXT    NOT NULL,
  country     TEXT    NOT NULL DEFAULT '',         -- two-letter code, "IN"
  osm_area    INTEGER NULL,                        -- Overpass area id of the boundary, if it has one
  bbox        TEXT    NOT NULL DEFAULT '',         -- "south,west,north,east"
  daily       INTEGER NOT NULL DEFAULT 1,          -- included in the daily search
  created_at  TEXT    NOT NULL
);

-- Delhi has far more listings than the rest, so it is searched in two halves.
INSERT INTO prospect_area (id, label, country, osm_area, bbox, created_at) VALUES
  ('south_delhi', 'South Delhi, India', 'IN', 3601942586, '28.3,76.8,28.62,77.4', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('north_delhi', 'North Delhi, India', 'IN', 3601942586, '28.62,76.8,29,77.4', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('gurugram', 'Gurugram, India', 'IN', 3603577685, '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('noida', 'Noida & Greater Noida, India', 'IN', 3601958053, '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('ghaziabad', 'Ghaziabad, India', 'IN', 3601958054, '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('faridabad', 'Faridabad, India', 'IN', 3601943060, '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

-- Big cities come in batches: the last listing read ("node/123"), or '' when there are no more.
ALTER TABLE prospect_search ADD COLUMN resume_after TEXT NOT NULL DEFAULT '';
