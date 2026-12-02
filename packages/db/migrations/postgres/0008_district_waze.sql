-- District browsing replaces GPS "near you": shops declare an area/district,
-- and may add an optional Waze link so customers can navigate straight to them.
ALTER TABLE shops ADD COLUMN district TEXT NOT NULL DEFAULT '';
ALTER TABLE shops ADD COLUMN waze_url TEXT;

-- Only index real districts; empty means "not set yet" and is filtered out.
CREATE INDEX shops_district ON shops (district) WHERE district <> '';
