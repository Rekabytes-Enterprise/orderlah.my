-- Multi-shop sellers. Each shop belongs to one seller; a NULL owner is a
-- platform-managed shop (the SHOP_USERNAME operator). Login and registration
-- issue tokens scoped to a seller id, and every shop query filters on it.
CREATE TABLE sellers (
  id BIGSERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at BIGINT NOT NULL DEFAULT EXTRACT(EPOCH FROM now())::BIGINT
);

ALTER TABLE shops ADD COLUMN seller_id BIGINT REFERENCES sellers(id) ON DELETE CASCADE;
CREATE INDEX shops_seller ON shops(seller_id);
