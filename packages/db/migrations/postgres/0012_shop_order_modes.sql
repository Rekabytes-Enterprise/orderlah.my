-- Order modes offered per shop: sellers choose which of delivery,
-- self pickup and dine-in customers may order through.
ALTER TABLE shops
  ADD COLUMN accepts_delivery BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN accepts_pickup BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN accepts_dine_in BOOLEAN NOT NULL DEFAULT TRUE;
