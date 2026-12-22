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
npx prisma migrate dev
npx prisma generate
```

### 4. Seed the Database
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

Use `orderService.quoteOrder(items)` to calculate the price without saving anything. After confirmation, `orderService.createOrder({ customerId, addressId, items })` checks address ownership and reloads menu availability and prices. A quote is not a reservation. New callers must authenticate, authorize and validate their inputs before calling services directly.

## 🛡️ Architecture & Safeguards
* **Input Validation:** Customer registration and payment identifiers use Zod schemas. Services also enforce domain rules such as menu availability and allowed order transitions.
* **Centralized Error Handling:** Uncaught exceptions and ORM constraint violations (`P2002`, `P2025`) are intercepted by a global 4-parameter Express middleware. Stack traces are strictly stripped in non-development environments to prevent reconnaissance leakage.
* **Financial Integrity:** Order line items persist immutable checkout price snapshots (`unit_price`) server-side, completely ignoring client-computed totals.
* **State Machine:** Order lifecycle progression is strictly unidirectional (`RECEIVED` -> `PREPARING` -> `DELIVERING` -> `COMPLETED`).

## 🗄️ Database Schema (8 Core Tables)
1. **`customers`** (`phone_number` unique B-Tree indexed)
2. **`addresses`** *(Enforced partial unique index: strictly one `is_default=true` per customer)*
3. **`menu_categories`**
4. **`menu_items`** *(Hybrid deletion: soft-deletes if tied to active orders)*
5. **`orders`**
6. **`order_items`** *(Historical price snapshotting)*
7. **`calls`**
8. **`payment_transactions`**

---
*Built strictly adhering to Git-Flow principles and layered domain architecture.*