-- Fingerprint / face sign-in. PASSKEY = browser (WebAuthn public key), DEVICE = phone app (hash of a random secret that
-- the phone keeps behind its fingerprint lock). No biometric data ever reaches the server.
CREATE TABLE "user_credentials" (
  "id" SERIAL PRIMARY KEY,
  "user_id" INTEGER NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "type" VARCHAR(10) NOT NULL CHECK ("type" IN ('PASSKEY', 'DEVICE')),
  "credential_id" TEXT NOT NULL,
  "public_key" BYTEA,
  "secret_hash" VARCHAR(64),
  "counter" BIGINT NOT NULL DEFAULT 0,
  "transports" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "label" VARCHAR(80) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_used_at" TIMESTAMP(3)
);
CREATE UNIQUE INDEX "user_credentials_credential_id_key" ON "user_credentials"("credential_id");
CREATE INDEX "user_credentials_user_id_idx" ON "user_credentials"("user_id");
