# E-Commerce Platform — Architecture, Security, Performance, QA, Deployment & Maintenance Plan

**Project:** `ecommerce_sim` (Simulated Client Project — Stage 8)  
**Scale Target:** 2,000,000 (20 lakh) registered users  
**Document Owner:** Architecture & Engineering Planning Lead (Agents 04, 08, 11, 12, 13)  
**Status:** Planning Specification — **NOT IMPLEMENTED / NOT BENCHMARKED IN LIVE INFRASTRUCTURE**  
**Standards Applied:** `company/COMPANY_RULES.md`, `architecture_standards.md`, `security_standards.md`, `testing_standards.md`, `documentation_standards.md`

> **Truthfulness & Evidence Notice:** All throughput targets, latency budgets, and RPO/RTO goals in this document are **engineering targets**, not measured production benchmarks. Cloud pricing and vendor SLAs are intentionally omitted where unverified. Actual performance numbers remain `NOT TESTED` until executed in an isolated staging environment against realistic seeded data.

---

## 1. Scope & Functional Coverage

The platform covers 14 core capabilities within a single deployable modular monolith:

| Domain | Core Capabilities |
| :--- | :--- |
| **Catalogue** | Categories, products, variants/SKUs, pricing (integer minor units), media via CDN + object storage |
| **Search** | Keyword search, typo tolerance, filters (category, price, in-stock), cursor/keyset pagination |
| **Accounts & Auth** | Registration, login, OAuth/OTP/password via managed Auth (Supabase Auth / OIDC), sessions, saved addresses |
| **Cart** | Guest cart (signed cookie/token) merged on login, authenticated persistent cart, quantity caps |
| **Inventory** | Stock on hand, time-boxed reservation holds during checkout, atomic decrement, release on expiry/cancel |
| **Checkout** | Address validation, server-side price/tax/shipping calculation, idempotent order creation |
| **Payment Gateway** | Hosted Checkout / Payment Element (Razorpay & Stripe), signed webhook verification, refunds |
| **Orders** | Order state machine, invoices, tracking status, cancellations, return/refund requests |
| **Notifications** | Transactional email (Resend) via DB outbox pattern (order confirmation, shipping, refunds, support updates) |
| **Support** | Ticket creation linked to order IDs, status updates, internal agent notes, SLA tracking |
| **Admin** | RBAC-protected backoffice (Catalogue CRUD, Inventory adjustments, Order fulfillment, Refund approval, Support) |
| **Monitoring** | `/api/health` readiness/liveness, structured logs, error tracking, latency & webhook failure alerts |
| **Backups** | Automated PITR + daily logical snapshots, encrypted off-site archive, periodic restore drills |

---

## 2. Workload Math & Capacity Modeling

Per **Rule 7 (Workload Realism)**, **20 lakh (2,000,000) registered users never equals 20 lakh concurrent users**. Registered accounts accumulate over years; active traffic follows daily and seasonal curves.

### 2.1 Realistic Traffic Assumptions

| Metric | Baseline Assumption | Calculation / Basis |
| :--- | :--- | :--- |
| **Registered Users** | 2,000,000 (20 lakh) | Total historical accounts in `users` table |
| **DAU (Daily Active Users)** | 1% – 2% of registered | **20,000 – 40,000 DAU** |
| **Average Session Depth** | 12 page/API requests per visit | Mix of SSR/ISR catalogue views, search, cart, and account reads |
| **Daily Requests** | 240,000 – 480,000 req/day | `20k–40k * 12` (excluding static CDN assets) |
| **Average RPS (24h flat)** | ~3 – 6 req/s | `480,000 / 86,400` |
| **Peak Business Hours (4x–6x avg + evening clustering)** | **50 – 150 req/s** | ~60% of daily traffic concentrated in a 4-hour evening window plus browse spikes |
| **Checkout / Order Conversion** | 2% – 4% of DAU | **400 – 1,600 orders/day** (~0.02 – 0.05 orders/s average; ~1 – 3 orders/s peak) |
| **Flash-Sale / Campaign Burst (10x peak)** | **500 – 1,500 req/s** (mostly reads), **15 – 30 orders/s** | Short 5–15 min bursts on promo drops; handled by CDN caching + PgBouncer + rate limiting |

### 2.2 Read vs. Write Breakdown & DB Impact

- **~85%–90% Reads (Catalogue, Product Detail, Search):** Offloaded heavily to CDN/ISR (`s-maxage` + `stale-while-revalidate`) and indexed Postgres read queries. At 150 req/s total, origin DB read queries are typically **25–45 queries/s** after CDN hit rates (70%–85% on public catalogue).
- **~10%–15% Dynamic/Authenticated Writes & Reads (Cart, Checkout, Orders, Webhooks, Admin):** Bypass CDN (`Cache-Control: no-store`), hitting Next.js server routes and Postgres via PgBouncer.
- **Database Sizing Estimate (3-year projection):**
  - 2M users (~1 KB/row + indexes) ≈ 3–4 GB
  - 50k–100k SKUs + attributes ≈ < 1 GB
  - 5M orders + 12M order items (3 years at ~4,500 avg orders/day growth) ≈ 15–25 GB
  - Audit logs, webhook events, support tickets (with archival/retention) ≈ 10–15 GB
  - **Total Active Hot DB Size:** **~30 – 50 GB** — comfortably fits on a single managed PostgreSQL primary (with an optional read replica added only if search/reporting saturates CPU).

### 2.3 Explicit Test Limitations

- These numbers are **analytical estimates** based on standard D2C/retail traffic ratios.
- Actual flash-sale concurrency depends on marketing push behavior (e.g., simultaneous SMS/push blasts to 2 lakh users).
- **Action:** Before launch, run k6 load tests against staging at `150 req/s` sustained and `500 req/s` burst (catalogue/search + `10–20 checkout/s`) to measure real p95 latency and PgBouncer wait times.

---

## 3. Recommended Stack & Modular Monolith Architecture

### 3.1 Stack Selection (No Premature Microservices)

| Layer | Choice | Rationale |
| :--- | :--- | :--- |
| **Frontend & API Runtime** | **Next.js (App Router) + TypeScript + Tailwind CSS** | Unified SSR/ISR + API Route Handlers/Server Actions; strong typing with Zod; fast CDN edge delivery for catalogue |
| **Database** | **PostgreSQL (Managed, e.g., Supabase Postgres / RDS)** | ACID transactions for inventory/orders, native Row Level Security (RLS), `tsvector` + `pg_trgm` full-text search, JSONB for flexible product specs |
| **Connection Pooling** | **PgBouncer (Transaction Pooling Mode)** | Prevents serverless/autoscaled Next.js workers from exhausting Postgres `max_connections` during bursts |
| **Object Storage & CDN** | **S3-compatible Object Storage / Supabase Storage + CDN** | Stores product images, generated PDF invoices, and support attachments with signed URLs for private docs |
| **Authentication** | **Supabase Auth (or OIDC/OAuth2 provider)** | Proven password hashing, OTP/OAuth, JWT/cookie session management; avoids custom crypto |
| **Payments** | **Razorpay (India primary) + Stripe (international/card fallback)** | Hosted Checkout / Elements minimizes PCI-DSS scope to **SAQ-A**; supports UPI, cards, netbanking, webhooks |
| **Transactional Email** | **Resend** | Clean API, DKIM/SPF deliverability, triggered asynchronously via a DB transactional outbox |
| **Background Work** | **Postgres Outbox + Scheduled Cron/Worker** | Handles email dispatch, reservation expiry cleanup, and webhook retries without introducing Kafka/Redis prematurely |
| **Observability** | **Structured JSON logs + Sentry + Uptime Monitor + DB Metrics** | Covers `/api/health`, slow query tracking (`pg_stat_statements`), and alerting |

### 3.2 Architecture Diagram

```mermaid
flowchart TD
    User["Shoppers & Admins (Browser / Mobile Web)"] -->|"HTTPS + WAF / Rate Limit"| CDN["CDN & Edge Cache (Static Assets + ISR Catalogue)"]
    CDN -->|"Cache Hit (Public Catalogue)"| User
    CDN -->|"Dynamic / Auth / Checkout (no-store)"| App["Next.js Modular Monolith"]

    subgraph Monolith["Next.js Modular Monolith (src/modules/*)"]
        Catalogue["catalogue & search"]
        AuthMod["auth & accounts"]
        CartCheckout["cart & checkout"]
        OrdersInv["orders & inventory"]
        PaymentsMod["payments & webhooks"]
        AdminSupport["admin & support"]
        NotifOutbox["notifications (outbox)"]
    end

    App --> Monolith
    Monolith -->|"Transaction Pooling"| PgBouncer["PgBouncer"]
    PgBouncer --> Postgres[("PostgreSQL Primary + PITR")]
    Monolith -->|"Pre-signed URLs / Uploads"| ObjStore["Object Storage (Product Media / Invoices)"]
    PaymentsMod -->|"Hosted Checkout / Refunds"| Gateway["Razorpay / Stripe"]
    Gateway -->|"Signed Webhooks (HTTPS)"| PaymentsMod
    Worker["Scheduled Job / Outbox Worker"] -->|"Poll & Send"| Resend["Resend Email API"]
    Worker -->|"Expire Stale Holds"| PgBouncer
```

### 3.3 Internal Module Boundaries

Organize code into strict domain modules (`src/modules/<domain>`) with explicit service interfaces and Zod contracts. Modules communicate via TypeScript function calls or shared DB transactions—**never** cross-module internal table mutations outside defined module services:
- `catalogue` (products, variants, categories, search queries)
- `accounts` (profiles, addresses, auth session helpers)
- `cart` (cart CRUD, guest-to-user merge)
- `inventory` (stock checks, atomic reserve/commit/release)
- `orders` (order creation, state transitions, invoice metadata)
- `payments` (checkout session creation, webhook verification, idempotency, refunds)
- `notifications` (outbox enqueue & Resend dispatcher)
- `support` (tickets, comments, admin assignment)
- `admin` (RBAC guards, audit logging, backoffice operations)

### 3.4 Architecture Decision Records (ADRs)

| ADR | Decision | Trade-off | SPOF / Mitigation |
| :--- | :--- | :--- | :--- |
| **ADR-01** | **Modular Monolith** over Microservices | Simpler deployment, single ACID transaction across cart/inventory/order, zero distributed-saga overhead. Harder to scale one module independently in isolation—acceptable at 50–150 req/s. | App tier stateless & horizontally scaled; DB is single primary (mitigated via PgBouncer, PITR, and read-replica option). |
| **ADR-02** | **Postgres FTS (`tsvector` + `pg_trgm`)** over Elasticsearch/Algolia | Eliminates sync pipelines and extra infra cost for 50k–100k SKUs. Less advanced semantic/vector ranking—can be added later behind the `search` module interface if SKU count or query complexity outgrows Postgres. | Primary DB CPU load from heavy `%LIKE%` queries (mitigated by GIN indexes, strict pagination, and debounced search). |
| **ADR-03** | **PgBouncer (Transaction Mode)** in front of Postgres | Essential for serverless/multi-instance Next.js; caps backend DB connections cleanly. Disallows session-level prepared statements/temp tables across transactions (`SET LOCAL` only). | PgBouncer instance managed by DB host or colocated redundant pooler. |
| **ADR-04** | **Postgres Outbox + Cron** over Redis + Kafka/BullMQ | Avoids operating queue brokers at Day 1. Slightly higher polling latency (5–30s) for emails/cleanup—completely acceptable for transactional emails and 15-min reservation expiry. | Cron scheduler failure (mitigated by `/api/health` outbox backlog depth check and alerting). |
| **ADR-05** | **Hosted Payment Checkout (Razorpay/Stripe)** over Direct Card Form | Keeps card PAN/CVV off our servers (**PCI-DSS SAQ-A**). Less visual customization inside the payment step—worth the massive security & compliance reduction. | Single gateway outage (mitigated by clean payment adapter abstraction supporting Razorpay + Stripe). |

---

## 4. Core Database Schema, Atomic Inventory & Webhook Idempotency

All tables follow `architecture_standards.md`: **UUID primary keys**, explicit foreign keys, `timestamptz` timestamps, and **integer minor units** (`price_paise` / `amount_minor` + ISO `currency` code) to eliminate floating-point rounding bugs.

### 4.1 Entity-Relationship Overview

```mermaid
erDiagram
    users ||--o{ addresses : has
    users ||--o{ carts : owns
    users ||--o{ orders : places
    users ||--o{ support_tickets : opens
    products ||--|{ product_variants : has
    product_variants ||--|| inventory : tracks
    product_variants ||--o{ cart_items : in
    orders ||--|{ order_items : contains
    orders ||--o{ inventory_reservations : locks
    orders ||--o{ payment_attempts : paid_via
    orders ||--o{ support_tickets : references
```

### 4.2 Core Tables & Indexing Strategy

| Table | Key Columns | Constraints & Indexes |
| :--- | :--- | :--- |
| `users` | `id (uuid PK)`, `email (citext)`, `role` (`customer`, `support`, `ops_admin`, `super_admin`), `created_at` | `UNIQUE(email)` |
| `addresses` | `id (uuid PK)`, `user_id (FK -> users)`, `full_name`, `phone`, `line1`, `city`, `postal_code`, `country`, `is_default` | `INDEX(user_id)` |
| `products` | `id (uuid PK)`, `slug`, `title`, `description`, `category_id (FK)`, `is_active`, `search_tsv (tsvector generated)`, `created_at` | `UNIQUE(slug)`, `GIN(search_tsv)`, `GIN(title gin_trgm_ops)`, `INDEX(category_id, is_active)` |
| `product_variants` | `id (uuid PK)`, `product_id (FK)`, `sku`, `attributes (jsonb)`, `price_minor (bigint)`, `currency (char(3))`, `is_active` | `UNIQUE(sku)`, `CHECK(price_minor >= 0)`, `INDEX(product_id)` |
| `inventory` | `variant_id (uuid PK, FK -> product_variants)`, `on_hand (int)`, `reserved (int)`, `updated_at` | `CHECK(on_hand >= 0)`, `CHECK(reserved >= 0)`, `CHECK(reserved <= on_hand)` |
| `carts` / `cart_items` | `carts(id, user_id, guest_token_hash, expires_at)`, `cart_items(id, cart_id, variant_id, qty)` | `UNIQUE(cart_id, variant_id)`, `CHECK(qty > 0 AND qty <= 20)` |
| `orders` | `id (uuid PK)`, `order_number (text)`, `user_id (FK)`, `status`, `subtotal_minor`, `tax_minor`, `shipping_minor`, `total_minor`, `currency`, `shipping_address_snapshot (jsonb)`, `idempotency_key (text)`, `expires_at`, `created_at` | `UNIQUE(order_number)`, `UNIQUE(user_id, idempotency_key)`, `INDEX(user_id, created_at DESC)`, `INDEX(status, expires_at)` |
| `order_items` | `id (uuid PK)`, `order_id (FK)`, `variant_id (FK)`, `sku_snapshot`, `title_snapshot`, `unit_price_minor`, `qty` | `CHECK(qty > 0)`, `INDEX(order_id)` |
| `inventory_reservations` | `id (uuid PK)`, `order_id (FK)`, `variant_id (FK)`, `qty`, `status` (`HELD`, `COMMITTED`, `RELEASED`, `EXPIRED`), `expires_at` | `INDEX(status, expires_at)`, `UNIQUE(order_id, variant_id)` |
| `payment_attempts` | `id (uuid PK)`, `order_id (FK)`, `provider` (`razorpay`, `stripe`), `provider_order_id`, `provider_payment_id`, `amount_minor`, `status`, `created_at` | `UNIQUE(provider, provider_order_id)`, `INDEX(order_id)` |
| `webhook_events` | `id (uuid PK)`, `provider`, `event_id (text)`, `event_type`, `payload_hash`, `status` (`PROCESSING`, `PROCESSED`, `FAILED`), `received_at`, `processed_at` | `UNIQUE(provider, event_id)` |
| `notification_outbox` | `id (uuid PK)`, `event_type`, `recipient_email`, `payload (jsonb)`, `status` (`PENDING`, `SENT`, `FAILED`), `attempts`, `next_retry_at` | `INDEX(status, next_retry_at)` |
| `support_tickets` | `id (uuid PK)`, `user_id (FK)`, `order_id (FK nullable)`, `subject`, `status`, `assigned_to (FK nullable)`, `created_at` | `INDEX(user_id, created_at DESC)`, `INDEX(status, created_at)` |
| `admin_audit_logs` | `id (uuid PK)`, `actor_id (FK)`, `action`, `target_type`, `target_id`, `diff_summary (jsonb)`, `ip_hash`, `created_at` | Append-only; `INDEX(created_at DESC)`, `INDEX(target_type, target_id)` |

### 4.3 Atomic Inventory Reservation & Order Transaction Design

Never check stock in application memory and then update in a separate query (classic TOCTOU oversell bug). All checkout reservations run inside a single PostgreSQL transaction (or `SECURITY DEFINER` RPC) with deterministic lock ordering to prevent deadlocks:

1. **Idempotency Check:** Client sends `Idempotency-Key` header on `POST /api/checkout`. If `(user_id, idempotency_key)` already exists in `orders`, return the existing `order_id` and payment session without reserving twice.
2. **Deterministic Row Lock:** Sort requested `variant_id`s ascending (`ORDER BY variant_id ASC`) and acquire row locks:
   ```sql
   SELECT variant_id, on_hand, reserved
   FROM inventory
   WHERE variant_id = ANY($1::uuid[])
   ORDER BY variant_id ASC
   FOR UPDATE;
   ```
3. **Atomic Availability Check & Hold:**
   - Verify `on_hand - reserved >= requested_qty` for every line item. If any fails, `ROLLBACK` and return `409 Conflict` with out-of-stock details.
   - Increment `inventory.reserved = reserved + requested_qty`.
   - Compute prices strictly from `product_variants.price_minor` on the server (**never** trust client-sent prices or totals).
   - Insert `orders` (`status = 'PENDING_PAYMENT'`, `expires_at = now() + interval '15 minutes'`), `order_items`, and `inventory_reservations` (`status = 'HELD'`).
   - `COMMIT` before calling Razorpay/Stripe API to create the external payment order/session (keeps DB locks short—under ~10–20 ms—never holding DB locks across external HTTP calls!).
4. **Payment Confirmation (Webhook or Verified Callback) Transaction:**
   - Lock `orders` row (`FOR UPDATE`).
   - Transition `PENDING_PAYMENT -> PAID` only if current status is `PENDING_PAYMENT`.
   - Update `inventory`: `on_hand = on_hand - qty`, `reserved = reserved - qty`, and mark `inventory_reservations.status = 'COMMITTED'`.
   - Enqueue order confirmation email into `notification_outbox` inside the **same transaction**.
5. **Reservation Expiry / Cancellation:**
   - Scheduled job runs every 1 minute for `orders WHERE status = 'PENDING_PAYMENT' AND expires_at < now()` (using `FOR UPDATE SKIP LOCKED` in batches of 100).
   - Before releasing, optionally poll gateway status once in case a webhook was delayed; if unpaid, transition order to `EXPIRED`, decrement `inventory.reserved`, and mark reservation `EXPIRED`.

### 4.4 Webhook Idempotency & Replay Protection

Payment gateways guarantee *at-least-once* delivery; duplicates and out-of-order events (`payment.captured` before/after `order.paid`) are normal:
1. **Verify Signature First:** Read raw request body; verify HMAC-SHA256 (`X-Razorpay-Signature`) or `Stripe-Signature` (which includes timestamp tolerance, e.g., 5 minutes) using `crypto.timingSafeEqual`. Reject invalid signatures with `401`/`400` immediately.
2. **Insert-First Deduplication:** Inside a DB transaction:
   ```sql
   INSERT INTO webhook_events (provider, event_id, event_type, payload_hash, status)
   VALUES ($1, $2, $3, $4, 'PROCESSING')
   ON CONFLICT (provider, event_id) DO NOTHING
   RETURNING id;
   ```
   - If `0` rows returned and existing status is `PROCESSED`, return `200 OK` immediately (idempotent no-op).
   - Also validate state transitions (`PENDING_PAYMENT -> PAID`, `PAID -> REFUNDED`) so out-of-order stale events cannot regress a `PAID` or `REFUNDED` order.

---

## 5. Security Architecture & Risk Register

Target baseline: **OWASP Top 10** and **OWASP ASVS Level 1** across the app, **Level 2** for authentication, PII, and payment/order modules.

### 5.1 Key Controls

- **PCI-DSS Scope Minimization (SAQ-A):** Never handle, log, or transmit raw PAN/CVV/UPI PINs on Next.js servers. Use Razorpay Checkout / Stripe Elements; store only `provider_order_id`, `provider_payment_id`, last-4/brand metadata if returned, and transaction status.
- **Auth & Sessions:** Managed Auth with `HttpOnly`, `Secure`, `SameSite=Lax` cookies; enforce rate limits and exponential backoff on login/OTP/password-reset routes; CSRF protection via `SameSite=Lax` + Origin/Host checks on state-changing routes.
- **IDOR Prevention & RLS:**
  - Never accept `user_id` from request body or query params for customer endpoints; always derive `actor_id` from the verified server session.
  - Scope every query (`WHERE user_id = $actor_id`) **and** enforce PostgreSQL Row Level Security (RLS) on `addresses`, `carts`, `orders`, `support_tickets` as defense-in-depth.
  - Use unpredictable UUIDs instead of sequential numeric IDs in public URLs.
- **Admin RBAC & Auditability:**
  - Separate admin roles (`support`, `ops_admin`, `super_admin`) enforced server-side on every admin route handler and server action.
  - Require MFA for all admin accounts; restrict admin login/panel by IP allowlist or VPN if operationally feasible; write immutable `admin_audit_logs` on price edits, inventory overrides, role changes, and refunds.
- **Input Validation, Headers & Uploads:**
  - Strict Zod schemas on every API route (`limit` capped at e.g. `<= 50`, integer quantities bounded).
  - Security headers in `next.config`: `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and strict `Content-Security-Policy` allowing only our origin and Razorpay/Stripe checkout scripts.
  - Validate file uploads (MIME + magic bytes + max 5 MB) for product images and support attachments; serve user-uploaded support files only via short-lived signed URLs from a private bucket.
- **Cache Safety:** `Cache-Control: no-store` on `/api/auth/*`, `/api/cart/*`, `/api/checkout/*`, `/api/orders/*`, `/api/admin/*`, and all authenticated pages so CDN/shared caches never leak user PII.

### 5.2 Risk Register

| ID | Risk Description | Category | Likelihood | Impact | Mitigation | Owner |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **R-01** | **Inventory oversell under flash-sale concurrency** | Tech / Biz | High | High | Row-level `FOR UPDATE` sorted lock + `CHECK(reserved <= on_hand)` constraint + 15-min hold TTL | DB (`08`) & Backend (`07`) |
| **R-02** | **Webhook spoofing or replay attacks** | Security | Medium | Critical | Raw-body HMAC signature verification (`timingSafeEqual`), timestamp window check, `UNIQUE(provider, event_id)` dedupe, monotonic order state machine | Backend (`07`) & AppSec (`11`) |
| **R-03** | **IDOR on orders, invoices, or support tickets** | Security | Medium | High | Server-derived `session.user.id`, UUID PKs, `WHERE user_id = $actor`, Postgres RLS policies, automated cross-user `403` tests | AppSec (`11`) & QA (`10`) |
| **R-04** | **Client-side price/discount tampering at checkout** | Security | Medium | Critical | Ignore client totals; recalculate unit prices, discounts, tax, and shipping strictly from DB inside checkout transaction | Backend (`07`) |
| **R-05** | **Admin account compromise / privilege escalation** | Security | Low | Critical | Mandatory MFA for staff roles, strict RBAC middleware, immutable `admin_audit_logs`, separate admin role claims | AppSec (`11`) & DevOps (`13`) |
| **R-06** | **DB connection exhaustion during traffic bursts** | Tech | High | High | PgBouncer transaction pooling, short transaction boundaries (no external HTTP inside DB txn), query timeouts (`statement_timeout = 5s`) | DB (`08`) & Perf (`12`) |
| **R-07** | **Card/PII leakage in logs or CDN cache** | Sec / Legal | Medium | Critical | Hosted checkout (SAQ-A), Pino/logger PII redaction, `Cache-Control: no-store` on all user/checkout routes | AppSec (`11`) |
| **R-08** | **Flash-sale bot scraping / inventory hoarding** | Sec / Cost | High | Medium | Edge WAF rate limiting per IP/account, max active unpaid holds per user (e.g., max 2 `PENDING_PAYMENT` orders), CAPTCHA/Turnstile only on suspicious spikes | DevOps (`13`) & Backend (`07`) |

---

## 6. Performance Targets & Benchmark Plan

> **Important:** Targets below are **Service Level Objectives (SLOs)** to validate in staging. Measured baseline = `NOT TESTED`.

### 6.1 Target Latency & Cache Matrix

| Endpoint / Flow | Caching Policy | Target p95 Latency (SLO) | Query & Pagination Rules |
| :--- | :--- | :--- | :--- |
| **Catalogue / Product Page** | CDN / ISR (`s-maxage=60, stale-while-revalidate=300`) | `< 150 ms` (CDN hit), `< 350 ms` (origin) | No N+1 queries; join variant/min-price summary |
| **Search (`GET /api/search`)** | Short edge/cache or dynamic | `< 300 ms` | Cursor/keyset or bounded offset (`limit <= 40`), GIN `tsvector` + `pg_trgm` index, query length `2..100` chars |
| **Cart (`GET/POST /api/cart`)** | `Cache-Control: no-store` | `< 200 ms` | Indexed by `user_id` / hashed guest token |
| **Checkout (`POST /api/checkout`)** | `Cache-Control: no-store` | `< 800 ms` (excl. gateway redirect) | DB lock held `< 25 ms`; external gateway call outside DB lock |
| **Webhook (`POST /api/webhooks/*`)** | `Cache-Control: no-store` | `< 300 ms` | Fast ack; heavy notifications deferred to `notification_outbox` |
| **Orders List (`GET /api/orders`)** | `Cache-Control: no-store` | `< 250 ms` | Cursor pagination (`created_at DESC, id DESC`), max 20/page |

### 6.2 Staging Load Test Plan (Agent 12)

1. **Seed Realistic Dataset:** 2,000,000 synthetic `users`, 50,000 `product_variants`, 500,000 historical `orders` so query planner statistics (`ANALYZE`) reflect real B-tree/GIN depths.
2. **Test Scenarios (k6):**
   - *Sustained Peak:* `150 req/s` (80% catalogue/search, 15% cart/account, 5% checkout) for 30 minutes.
   - *Flash-Sale Burst:* Ramp to `500 req/s` reads + `20 concurrent checkouts/s` on a single hot SKU with 100 units in stock.
   - *Pass Criteria:* `0` oversold units (`on_hand >= 0`, `reserved >= 0`), `< 0.5%` 5xx error rate, PgBouncer pool wait `< 50 ms`, p95 within SLOs.

---

## 7. QA & Verification Strategy

Aligned with `company/standards/testing_standards.md`:

| Gate | Scope & Tooling | Release Blocking Criteria |
| :--- | :--- | :--- |
| **Gate 1 — Static** | `npx tsc --noEmit`, `npm run lint`, `npm audit --audit-level=high`, secret scan (Gitleaks) | Any TS/lint error, leaked secret, or unmitigated Critical/High dependency CVE |
| **Gate 2 — Unit & Security (Vitest)** | Zod input boundary checks, server price calculation, HMAC webhook signature tamper/replay rejection, state-machine transition guards, RBAC guard unit tests | Any failing security/financial assertion |
| **Gate 3 — Integration & E2E (Playwright + Real Postgres against `next start`)** | 1. Browse -> Search -> Cart -> Guest-to-Login Merge -> Checkout -> Sandbox Payment Webhook -> Order `PAID` & stock decremented.<br>2. **Concurrency Race Test:** 20 parallel checkouts for 5 units -> exactly 5 succeed, 15 get `409 Conflict`.<br>3. **Auth/IDOR Matrix:** Unauthenticated -> `401`; User A accessing User B's order/address/ticket -> `403`; Customer calling `/api/admin/*` -> `403`.<br>4. **Persistence:** Restart Next.js server and verify orders, outbox, and inventory state persist. | Any P0/P1 defect, oversell, or `401`/`403` bypass |
| **Gate 4 — Production Build** | `npm run build` | Build failure |

*Rule:* No test may be marked `PASS` without captured command output against the current commit, and no security check may be mocked away in Gate 3.

---

## 8. Deployment, Monitoring, Backup/Restore & Maintenance Plan

### 8.1 Environment Separation & CI/CD

- **Environments:** `dev` (local + sandbox keys), `staging` (isolated DB + Razorpay/Stripe test mode), `production` (isolated DB + live keys). Never share credentials or DB instances across environments.
- **CI/CD Pipeline (GitHub Actions):**
  1. On PR: Gate 1 (typecheck, lint, secret scan) + Gate 2 (Vitest) + Gate 4 (`next build`).
  2. On merge to `staging`: Apply idempotent SQL migrations to staging -> run Gate 3 E2E + smoke checks.
  3. On `production` release: **Requires explicit Human Founder approval (Human Approval Gate 2)** before running migrations, DNS changes, or promoting the build.
- **Rollback Procedure:**
  - Application rollback: Instant promote/redeploy previous immutable build tag.
  - Database rule: All schema migrations must be **backward-compatible (expand-and-contract)** so an app rollback never breaks against the latest schema; avoid destructive `DROP COLUMN` in the same release as code removal.

### 8.2 Environment Variable Inventory (Names Only — Never Commit Values)

```text
# App & Auth
NEXT_PUBLIC_APP_URL
AUTH_URL
AUTH_SECRET
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY

# Database (PgBouncer pooled + Direct for migrations)
DATABASE_URL
DIRECT_DATABASE_URL

# Object Storage
STORAGE_ENDPOINT
STORAGE_BUCKET_PUBLIC
STORAGE_BUCKET_PRIVATE
STORAGE_ACCESS_KEY_ID
STORAGE_SECRET_ACCESS_KEY

# Payments
RAZORPAY_KEY_ID
RAZORPAY_KEY_SECRET
RAZORPAY_WEBHOOK_SECRET
STRIPE_SECRET_KEY
STRIPE_WEBHOOK_SECRET

# Email & Monitoring
RESEND_API_KEY
RESEND_FROM_EMAIL
SENTRY_DSN
CRON_SECRET
```

### 8.3 Migration Order

1. `001_extensions_and_types.sql` (`pgcrypto`, `citext`, `pg_trgm`, enums)
2. `002_users_addresses_rbac.sql`
3. `003_catalogue_variants_search_indexes.sql`
4. `004_inventory_and_carts.sql`
5. `005_orders_reservations_payments.sql`
6. `006_webhooks_outbox_support_audit.sql`
7. `007_rls_policies.sql` (strict least-privilege policies for `authenticated`, `anon`, `service_role`)
8. `008_atomic_checkout_and_webhook_rpcs.sql`

### 8.4 Monitoring & Alerting (`/api/health`)

- **Endpoint:** `GET /api/health` checks DB connectivity (`SELECT 1`), PgBouncer responsiveness, and outbox backlog age; returns `200 OK` (`no-store`) or `503 Service Unavailable` without leaking stack traces or secrets.
- **Alerts (P0/P1 triggers):**
  - Uptime check failure > 2 consecutive minutes (1-min probe interval).
  - HTTP 5xx rate > 1% over 5 minutes.
  - Checkout/payment webhook failure spike or signature-failure surge.
  - `notification_outbox` pending messages older than 10 minutes.
  - DB CPU > 80% sustained or PgBouncer queued connections > 20.
  - Daily backup job failure.

### 8.5 Backup, Restore & Disaster Recovery Runbook

| Metric / Policy | Target | Implementation |
| :--- | :--- | :--- |
| **RPO (Recovery Point Objective)** | **<= 5 minutes** | Continuous WAL archiving / Point-in-Time Recovery (PITR) on managed Postgres |
| **RTO (Recovery Time Objective)** | **<= 60 minutes** | Automated PITR restore to new primary + DNS/connection-string cutover |
| **Retention** | 7-day PITR + 30-day daily encrypted logical backups + 90-day object-storage versioning | Cross-region encrypted backup bucket; zero plaintext PII backups on developer machines |

**Quarterly (or Monthly Pre-Peak) Restore Drill Steps:**
1. Provision isolated temporary staging Postgres instance.
2. Restore latest PITR snapshot / `pg_restore` from encrypted archive.
3. Run integrity checks: row counts on `orders`, `inventory`, `payment_attempts`, verify `CHECK(reserved <= on_hand)` and zero negative balances.
4. Point staging Next.js container to restored DB and execute smoke E2E (login, search, order history).
5. Record restore duration (actual RTO), data freshness (actual RPO), and sign off in maintenance log; tear down temporary DB.

### 8.6 Maintenance & Renewal Calendar

| Cadence | Operational Task | Owner |
| :--- | :--- | :--- |
| **Daily (Automated)** | Verify backup completion, check `/api/health`, scan failed `notification_outbox` & stale `PENDING_PAYMENT` orders | Maintenance (`15`) |
| **Weekly** | Review Sentry error trends, `pg_stat_statements` top slow queries, and `npm audit` / Dependabot security PRs | DevOps (`13`) & Maintenance (`15`) |
| **Monthly** | Rotate/verify webhook test alerts, review admin audit logs, run staging backup restore drill | DB (`08`) & AppSec (`11`) |
| **Quarterly / Annual** | TLS/SSL auto-renewal check (30-day expiry alert), domain registration renewal (auto-renew + 60-day alert), API key & `CRON_SECRET` rotation | DevOps (`13`) & Human Founder |

---

## 9. Sign-Off & Review Gates

Per `company/COMPANY_OPERATING_MODEL.md`, before any implementation or paid cloud provisioning begins:
- [ ] **Technical Reality Checker (`R1`):** Confirm stack simplicity, DB locking model, and workload realism.
- [ ] **Security Auditor (`R3`):** Sign off on PCI SAQ-A boundary, webhook idempotency, RBAC, and RLS design.
- [ ] **Quality Auditor (`R4`):** Approve Gate 1–4 verification criteria and concurrency test scope.
- [ ] **Human Founder Approval Gate:** Approve cloud tier budget, domain/DNS setup, and staging/production provisioning.
