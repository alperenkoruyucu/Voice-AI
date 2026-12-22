# Voice AI & Restaurant Automation Backend

A robust, production-ready backend service for voice-AI-driven food ordering and restaurant automation, built with Node.js (Express) and PostgreSQL.

## 🚀 Technologies
- **Runtime:** Node.js LTS
- **Framework:** Express.js
- **Database:** PostgreSQL
- **ORM:** Prisma v7 (Pg-Adapter)
- **Validation:** Zod v4 *(Fail-Fast Pipeline)*
- **Logger:** Pino & Pino-Pretty

## 📦 Getting Started

### 1. Install Dependencies
```bash
cd backend
npm install
```

### 2. Configure Environment Variables
Copy the example environment file and set your local credentials:
```bash
cp .env.example .env
```
Ensure your `.env` contains the required flags:
```env
DATABASE_URL="postgresql://user:password@localhost:5432/voice_ai_dev?schema=public"
NODE_ENV="development"
```
Set `ADMIN_EMAIL`, `ADMIN_PASSWORD` and a strong random `JWT_SECRET` in `.env`. The server will not start if any of them are empty. Keep the iyzico settings from `.env.example` and configure the sandbox keys as described in the [project README](../README.md).

### 3. Run Database Migrations & Generate ORM Engine
```bash
npx prisma migrate deploy
npx prisma generate
```

### 4. Seed the Database (new development databases only)
Populate initial menu categories, 12 sample items, and 3 VIP test customers:
```bash
npm run seed
```

### 5. Start the Server
```bash
npm run dev   # Development mode with nodemon
```

## 🧪 Instant API Testing
Import **`postman_collection.json`**, select a local environment containing `adminEmail` and `adminPassword`, and run **Admin Login**. The collection uses `adminToken` for subsequent requests. See [Admin API access](../README.md#admin-api-access) for the protected routes and token lifetime.

Run `npm test` for checks without PostgreSQL. `npm run test:integration` exercises the restaurant and payment APIs against temporary schemas in a local PostgreSQL database using `DATABASE_URL` from `.env`. The payment suite mocks iyzico; `npm run test:payments` runs just that suite.

## Service layer
The customer, address, menu, order and payment controllers adapt HTTP requests and responses. Their counterparts in `src/services` accept plain arguments and own the Prisma queries, transactions and business rules. Expected failures use `ServiceError` codes; the Express error handler translates those codes into HTTP responses.

Use `orderService.quoteOrder(items)` to calculate the price without saving anything. After confirmation, `orderService.createOrder({ customerId, addressId, items, idempotencyKey })` returns the order. Both methods validate the basket. New orders check address ownership and reload menu availability and prices. A quote is not a reservation. Callers outside Express must authenticate, authorize and validate their inputs before calling services directly.

## Order confirmation retries
For `POST /api/orders`, generate a unique `Idempotency-Key` once per confirmed order (e.g. a UUID). Keep it across timeouts, retries and repeated tool calls. Use a new key for a new order, even if the basket is identical. Do not include personal data in keys.

- Send the header or the `idempotencyKey` body field. Both must match if supplied. Keys are case-sensitive, 1–128 characters from `A-Z`, `a-z`, `0-9`, `.`, `_`, `:` and `-`. Omitting both creates a new order on every successful request.
- `201`: a new order and its optional key were saved atomically. Failed attempts do not reserve keys.
- `200` with `Idempotency-Replayed: true`: same key, customer, address and product/quantity lines. Line order does not matter. The response shows the current order state and original prices, even if the menu changed.
- `409`: the key belongs to a different customer, address or basket. Keys remain bound while the order exists, including after cancellation.

In Postman, set `orderIdempotencyKey` in your local environment, enable the optional header on **Create Order** and send the request twice. The order ID should be identical.

## 🛡️ Architecture & Safeguards
* **Input Validation:** Customer, address, menu and order requests use Zod schemas. IDs must be positive integers. Orders accept 1–100 lines, quantities 1–999 and a maximum page size of 100. Menu prices must be positive with at most eight whole digits and two decimal places. Zod failures return `400` with field paths in `details`.
* **Centralized Error Handling:** Uncaught exceptions and ORM constraint violations (`P2002`, `P2025`) are intercepted by a global 4-parameter Express middleware. Stack traces are strictly stripped in non-development environments to prevent reconnaissance leakage.
* **Financial Integrity:** Order line items persist immutable checkout price snapshots (`unit_price`) server-side, completely ignoring client-computed totals.
* **State Machine:** Order lifecycle progression is strictly unidirectional (`RECEIVED` -> `PREPARING` -> `DELIVERING` -> `COMPLETED`).

## 🗄️ Database Schema (9 Core Tables)
1. **`customers`** (`phone_number` unique B-Tree indexed)
2. **`addresses`** *(Enforced partial unique index: strictly one `is_default=true` per customer)*
3. **`menu_categories`**
4. **`menu_items`** *(Hybrid deletion: soft-deletes if tied to active orders)*
5. **`orders`**
6. **`order_items`** *(Historical price snapshotting)*
7. **`calls`**
8. **`payment_transactions`**
9. **`order_confirmations`** *(Unique key per confirmed order, deleted with the order)*

---
*Built strictly adhering to Git-Flow principles and layered domain architecture.*