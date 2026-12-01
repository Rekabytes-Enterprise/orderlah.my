-- Sequential shop-prefixed order codes, customers, and the customer login.
-- codes: every order gets a per-shop counter formatted PREFIX0001 (RE0001 for
-- rekabytes, KC0001 for kiutt-cafe). Existing CF- orders keep their id as the
-- display code. customers: Reka Bytes identities that place web orders.
CREATE TABLE customers (
  id BIGSERIAL PRIMARY KEY,
  email TEXT,
  name TEXT NOT NULL,
  auth_issuer TEXT NOT NULL,
  auth_sub TEXT NOT NULL,
  created_at BIGINT NOT NULL DEFAULT EXTRACT(EPOCH FROM now())::BIGINT,
  UNIQUE (auth_issuer, auth_sub)
);

ALTER TABLE shops ADD COLUMN next_order_no BIGINT NOT NULL DEFAULT 1;

ALTER TABLE orders ADD COLUMN code TEXT, ADD COLUMN customer_id BIGINT REFERENCES customers(id);

UPDATE orders SET code = id WHERE code IS NULL;
ALTER TABLE orders ALTER COLUMN code SET NOT NULL;
ALTER TABLE orders ADD CONSTRAINT orders_code_unique UNIQUE (code);
