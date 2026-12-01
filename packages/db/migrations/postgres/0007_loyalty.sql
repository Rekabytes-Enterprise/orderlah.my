-- Loyalty: 2% cashback platform-wide. 2 points per RM 1 paid, 100 points = RM 1
-- (so 1 point = 1 sen). Points belong to the customer, not the shop; earned
-- when an order completes, redeemable at checkout in whole-RM blocks. The
-- discount is shop-funded: the payable (and the QR amount) is reduced.
ALTER TABLE customers ADD COLUMN points_balance BIGINT NOT NULL DEFAULT 0;

CREATE TABLE loyalty_ledger (
  id BIGSERIAL PRIMARY KEY,
  customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  delta BIGINT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('earned', 'redeemed', 'reversed')),
  order_id TEXT REFERENCES orders(id) ON DELETE SET NULL,
  created_at BIGINT NOT NULL DEFAULT EXTRACT(EPOCH FROM now())::BIGINT
);
CREATE INDEX loyalty_customer ON loyalty_ledger(customer_id, created_at DESC);

ALTER TABLE orders ADD COLUMN points_used BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN points_discount INT NOT NULL DEFAULT 0,
  ADD COLUMN points_earned BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN points_refunded BOOLEAN NOT NULL DEFAULT false;
