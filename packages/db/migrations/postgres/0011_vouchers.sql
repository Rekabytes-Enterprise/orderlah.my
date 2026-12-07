-- Vouchers: seller-created discount codes, redeemed at checkout.
-- One row per code; `used` counts settled (non-refunded) redemptions.
CREATE TABLE vouchers (
  id BIGSERIAL PRIMARY KEY,
  shop_id BIGINT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('percent', 'fixed')),
  value INTEGER NOT NULL CHECK (value > 0),
  cap INTEGER,
  min_spend INTEGER NOT NULL DEFAULT 0,
  max_uses INTEGER,
  used INTEGER NOT NULL DEFAULT 0,
  per_customer_once BOOLEAN NOT NULL DEFAULT TRUE,
  valid_from BIGINT,
  valid_to BIGINT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at BIGINT NOT NULL DEFAULT EXTRACT(EPOCH FROM now())::BIGINT
);
CREATE INDEX vouchers_shop ON vouchers (shop_id);

-- The order's own voucher fields, so every order payload can show them
-- without joins. payable = total - points_discount - voucher_discount.
ALTER TABLE orders ADD COLUMN voucher_code TEXT, ADD COLUMN voucher_discount INTEGER NOT NULL DEFAULT 0;

-- One row per redemption; refunded rows free the use and let the customer
-- redeem again.
CREATE TABLE voucher_redemptions (
  id BIGSERIAL PRIMARY KEY,
  voucher_id BIGINT NOT NULL REFERENCES vouchers(id) ON DELETE CASCADE,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  customer_id BIGINT REFERENCES customers(id),
  discount INTEGER NOT NULL,
  refunded BOOLEAN NOT NULL DEFAULT FALSE,
  created_at BIGINT NOT NULL DEFAULT EXTRACT(EPOCH FROM now())::BIGINT,
  UNIQUE (order_id)
);
CREATE INDEX voucher_redemptions_voucher ON voucher_redemptions (voucher_id);
CREATE INDEX voucher_redemptions_customer ON voucher_redemptions (voucher_id, customer_id);
