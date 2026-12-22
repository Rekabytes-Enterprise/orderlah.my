-- Bundles: a set price for a list of choices the customer fills in.
-- `choices` is an ordered JSON array validated by the backend:
--   [{ id, name, mode: "items" | "categories",
--      items: [{ productId, extra }],            -- mode "items"
--      categoryIds: [], wholeMenu, includedUpTo, -- mode "categories"
--      max, required }]
-- Product and category ids that no longer exist are ignored when it is read.
CREATE TABLE bundles (
  id BIGSERIAL PRIMARY KEY,
  shop_id BIGINT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL CHECK (price >= 0),
  image TEXT,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  choices JSONB NOT NULL,
  created_at BIGINT NOT NULL DEFAULT EXTRACT(EPOCH FROM now())::BIGINT
);
CREATE INDEX bundles_shop ON bundles(shop_id);

-- Bundle lines of the server-side basket. The same bundle may appear more
-- than once with different picks, so lines have their own id.
CREATE TABLE cart_bundles (
  id BIGSERIAL PRIMARY KEY,
  customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  shop_id BIGINT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  bundle_id BIGINT NOT NULL REFERENCES bundles(id) ON DELETE CASCADE,
  picks JSONB NOT NULL,
  qty INT NOT NULL CHECK (qty BETWEEN 1 AND 50),
  note TEXT NOT NULL DEFAULT '',
  pos INT NOT NULL DEFAULT 0
);
CREATE INDEX cart_bundles_customer ON cart_bundles(customer_id);

-- Keeps products and bundles in the order the customer sees them.
ALTER TABLE cart_items ADD COLUMN pos INT NOT NULL DEFAULT 0;

-- Orders keep a copy of what was picked: [{ productId, name, qty, extra }].
ALTER TABLE order_items
  ADD COLUMN bundle_id BIGINT REFERENCES bundles(id) ON DELETE SET NULL,
  ADD COLUMN picks JSONB NOT NULL DEFAULT '[]'::jsonb;
