BEGIN;

CREATE TABLE "order_confirmations" (
    "key" VARCHAR(128) NOT NULL,
    "order_id" INTEGER NOT NULL,
    CONSTRAINT "order_confirmations_pkey" PRIMARY KEY ("key"),
    CONSTRAINT "order_confirmations_order_id_fkey" FOREIGN KEY ("order_id")
        REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "order_confirmations_order_id_key" ON "order_confirmations"("order_id");

COMMIT;
