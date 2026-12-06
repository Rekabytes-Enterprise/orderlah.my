-- Web push subscriptions for seller order alerts. One row per browser
-- device; the endpoint+keys are the address book of the push service.
CREATE TABLE push_subscriptions (
  id BIGSERIAL PRIMARY KEY,
  seller_id BIGINT NOT NULL REFERENCES sellers(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at BIGINT NOT NULL DEFAULT EXTRACT(EPOCH FROM now())::BIGINT
);

CREATE INDEX push_subscriptions_seller ON push_subscriptions (seller_id);
