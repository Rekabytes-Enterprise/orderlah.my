-- Server-side carts. The basket moves out of localStorage and onto the
-- authenticated customer, so it survives reloads, devices and PWA installs,
-- and prices/availability are validated by the backend, not the browser.
-- A cart belongs to exactly one shop (each shop has its own payment QR);
-- adding from a different shop replaces the basket (the UI confirms first).
CREATE TABLE cart_items (
  customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  shop_id BIGINT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  product_id BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  qty INT NOT NULL CHECK (qty BETWEEN 1 AND 50),
  note TEXT NOT NULL DEFAULT '',
  added_at BIGINT NOT NULL DEFAULT EXTRACT(EPOCH FROM now())::BIGINT,
  PRIMARY KEY (customer_id, product_id, note)
);
CREATE INDEX cart_customer ON cart_items(customer_id);
