BEGIN;

-- Some development databases already have the checkout columns via db push.
ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "payment_url" TEXT,
  ADD COLUMN IF NOT EXISTS "payment_expires_at" TIMESTAMP(3);

ALTER TABLE "payment_transactions"
  ADD COLUMN IF NOT EXISTS "transaction_id" TEXT,
  ADD COLUMN IF NOT EXISTS "expires_at" TIMESTAMP(3),
  ADD COLUMN "receipt_id" UUID NOT NULL DEFAULT gen_random_uuid();

CREATE UNIQUE INDEX "payment_transactions_provider_transaction_id_key"
  ON "payment_transactions" ("provider", "transaction_id");
CREATE UNIQUE INDEX "payment_transactions_receipt_id_key"
  ON "payment_transactions" ("receipt_id");

COMMIT;
