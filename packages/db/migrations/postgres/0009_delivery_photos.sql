-- Delivery proof: up to 2 private /uploads paths attached by the seller,
-- shown to the customer on the delivered order. Never the public CDN.
ALTER TABLE orders ADD COLUMN delivery_photos TEXT[] NOT NULL DEFAULT '{}';
