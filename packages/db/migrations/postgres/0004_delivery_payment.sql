-- Delivery focus + QR payment receipts.
-- Shops gain an optional payment QR image the customer scans at checkout.
-- Orders gain a delivery address and an optional payment receipt (PNG/JPG/
-- WebP/PDF stored on the local uploads volume, never on the public CDN).
-- order_type now also allows 'delivery'; pickup and dine_in stay valid.
ALTER TABLE shops ADD COLUMN payment_qr TEXT;

ALTER TABLE orders ADD COLUMN delivery_address TEXT,
  ADD COLUMN payment_proof TEXT,
  ADD COLUMN payment_submitted_at BIGINT;

ALTER TABLE orders DROP CONSTRAINT orders_order_type_check;
ALTER TABLE orders ADD CONSTRAINT orders_order_type_check
  CHECK (order_type IN ('pickup', 'dine_in', 'delivery'));
