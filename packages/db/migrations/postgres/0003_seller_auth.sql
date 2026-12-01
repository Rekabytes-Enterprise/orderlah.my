-- Reka Bytes account sign-in (rekabytes-auth, OIDC), same pattern as Rooxcode.
-- Sellers are identified by (auth_issuer, auth_sub); email and password become
-- optional because Google/GitHub identities have no local password. The flows
-- table holds one-shot PKCE state rows for the pending sign-in dance.
ALTER TABLE sellers ADD COLUMN auth_issuer TEXT, ADD COLUMN auth_sub TEXT;
ALTER TABLE sellers ALTER COLUMN email DROP NOT NULL;
ALTER TABLE sellers ALTER COLUMN password_hash DROP NOT NULL;
CREATE UNIQUE INDEX sellers_reka_identity ON sellers(auth_issuer, auth_sub) WHERE auth_sub IS NOT NULL;

CREATE TABLE seller_auth_flows (
  state TEXT PRIMARY KEY,
  nonce TEXT NOT NULL,
  verifier TEXT NOT NULL,
  expires_at BIGINT NOT NULL
);
