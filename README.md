# Voice AI & Restaurant Automation System

A monorepo containing a Node.js/PostgreSQL backend service for food ordering and a React (Vite) admin dashboard.

## 🚀 Technologies
* **Backend:** Node.js, Express.js, PostgreSQL, Prisma ORM, Zod v4, Pino
* **Frontend:** React, Vite, Tailwind CSS v4, React Router
* **Payments:** İyzico Checkout Form (Sandbox & Production)
* **Architecture:** Monorepo, REST API, Layered Domain Architecture

## 📂 Project Structure
```text
VOICEAI/
├── backend/       # Core API, database models, and validation logic
└── admin-panel/   # React-based UI for restaurant management
```

## 🛠️ Getting Started

### 1. Backend Setup (API & Database)
Open your terminal and navigate to the backend directory:
```bash
cd backend
npm install
```
Configure your environment variables:
```bash
cp .env.example .env
```
Edit `.env` and fill in the required values:
```env
# Database
DATABASE_URL="postgresql://user:password@localhost:5432/voice_ai_dev?schema=public"
NODE_ENV="development"

# İyzico — get these from https://sandbox.iyzipay.com → Settings → Company Settings
IYZICO_API_KEY="your_sandbox_api_key_here"
IYZICO_SECRET_KEY="your_sandbox_secret_key_here"
IYZICO_URI="https://sandbox-api.iyzipay.com"
IYZICO_CALLBACK_URL="http://localhost:3000/api/payments/webhook"
PAYMENT_RESULT_URL="http://localhost:5173/payment/result"
IYZICO_SANDBOX_IDENTITY_NUMBER="11111111111"
IYZICO_SANDBOX_EMAIL="sandbox@example.com"
```

Set `ADMIN_EMAIL`, `ADMIN_PASSWORD` and a strong `JWT_SECRET` in `backend/.env`.
Apply the checked-in migrations and start the server (only seed a new development database):
```bash
npx prisma migrate deploy
npx prisma generate
npm run seed
npm run dev
```
*The backend API will run on `http://localhost:3000`*

### 2. Frontend Setup (Admin Panel)
Open a **new** terminal window and navigate to the frontend directory:
```bash
cd admin-panel
npm install
```
Configure frontend environment variables:
```bash
cp .env.example .env
# Ensure your .env contains:
# VITE_API_BASE_URL="http://localhost:3000/api"
```
Start the Vite development server:
```bash
npm run dev
```
*The Admin Panel will run on `http://localhost:5173`*

## 💳 Payment Integration (İyzico)

The system uses **İyzico Checkout Form** to generate hosted payment pages for orders.

### Sandbox walkthrough
1. Sign in, open **Sipariş Yönetimi → İncele / Yönet** for a `RECEIVED` order with a delivery city, and create or copy the payment link. For API clients, use the token from `POST /api/auth/login` as `Authorization: Bearer <token>` on admin requests.
2. Open the link in a browser and use an [iyzico sandbox card](https://docs.iyzico.com/ek-bilgiler/test-kartlari). Never use a real card for testing.
3. The [Checkout Form](https://docs.iyzico.com/odeme-metotlari/odeme-formu/cf-entegrasyonu/cf-baslatma) posts a token to the callback. Despite its route name, this is the browser return, not a separate merchant notification webhook. The server [retrieves the result](https://docs.iyzico.com/odeme-metotlari/odeme-formu/cf-entegrasyonu/cf-sorgulama) and redirects to the public `/payment/result?receipt=...` page. The page reads only the stored outcome, never a client-provided success flag.
4. On approval (`SUCCESS`, `fraudStatus=1`, matching basket and TRY amount), payment and order are updated atomically. Only `RECEIVED` advances to `PREPARING`. Late charges on cancelled orders require manual refund review; cancellation does **not** issue a refund.
5. The admin panel reads the open order (or the current list page) every five seconds while a checkout is pending. It pauses in hidden tabs and refreshes when the tab becomes visible. These reads do not contact iyzico.
6. If the browser closes before returning, use **Ödemeyi kontrol et** in the order detail to query iyzico directly. Lookup errors, mismatches and fraud review stay pending. Retry verification before taking another payment. Explicit [bank declines](https://docs.iyzico.com/ek-bilgiler/hata-kodlari) allow a fresh attempt.

### API
| Method | Endpoint | Body | Description |
|--------|----------|------|-------------|
| `POST` | `/api/payments/create-link` | `{ "orderId": 1 }` | Admin: creates or reuses checkout; returns `paymentUrl`, `token`, `expiresAt` |
| `POST` | `/api/payments/check` | `{ "orderId": 1 }` | Admin: rechecks the latest attempt; reload order details after 204 |
| `POST` | `/api/payments/webhook` | URL-encoded `token` | Checkout callback, 303 redirect |
| `GET` / `POST` | `/api/payments/result/:receipt` | — | Read status / retry a pending lookup using the opaque receipt UUID |

### Environment Variables
| Variable | Description |
|----------|-------------|
| `IYZICO_API_KEY` | API key from İyzico Sandbox / Production panel |
| `IYZICO_SECRET_KEY` | Secret key from İyzico Sandbox / Production panel |
| `IYZICO_URI` | `https://sandbox-api.iyzipay.com` (sandbox) or `https://api.iyzipay.com` (production) |
| `IYZICO_CALLBACK_URL` | Absolute backend callback URL ending in `/api/payments/webhook` |
| `PAYMENT_RESULT_URL` | Absolute frontend URL ending in `/payment/result` |
| `IYZICO_SANDBOX_IDENTITY_NUMBER`, `IYZICO_SANDBOX_EMAIL` | Test buyer identity and fallback email; ignored by the production API |

> **Sandbox keys** can be obtained from [sandbox.iyzipay.com](https://sandbox.iyzipay.com) → Settings → Company Settings.

Localhost is for same-machine development only. Use publicly reachable HTTPS URLs with valid certificates for hosted checkout. Set `VITE_API_BASE_URL` to the public API base ending in `/api` and configure the frontend host to serve `index.html` for `/payment/result`. Restart both services after changing environment variables.

Production checkout requires the buyer's real full name, email, city and 11-digit `identityNumber` in the create-link request. The panel prompts for it when required; the application does not store it in PostgreSQL. Never put credentials or real buyer identifiers in frontend environment variables.

### Automated checks
From `admin-panel`, run `npm test` to check payment refresh timing, visibility, cancellation and retries.

From `backend`, run `npm test` for validation tests and `npm run test:payments` for HTTP and PostgreSQL tests. The latter requires a local `DATABASE_URL` with schema creation privileges, runs all migrations in an isolated temporary schema, and mocks the iyzipay SDK. Neither suite charges a card.

## 🧪 Instant API Testing
A pre-configured Postman suite (`postman_collection.json`) is included in the `backend` directory. Import it into Postman to instantly verify all core lifecycles, transactional edge cases, and Zod trigger validations.

## 🛡️ Architecture & Safeguards
* **Strict Input Validation:** All inbound API payloads pass through declarative `Zod` schemas (Fail-Fast Pipeline).
* **Centralized Error Handling:** Uncaught exceptions and ORM constraint violations are intercepted globally. Stack traces are strictly stripped in production.
* **Financial Integrity:** Order line items persist immutable checkout price snapshots (`unit_price`) server-side, ignoring client-computed totals.
* **State Machine:** Order lifecycle progression is strictly unidirectional.
