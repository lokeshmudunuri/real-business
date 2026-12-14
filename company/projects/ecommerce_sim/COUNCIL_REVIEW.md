# Independent Review Council Report — `ecommerce_sim`

- **Project:** `ecommerce_sim` (Stage 8 Simulation — E-Commerce Platform for 20 Lakh / 2,000,000 Registered Users)
- **Reviewed Documents:**
  - `SRS.md` (Agent 02 — Client Requirements Analyst)
  - `ARCHITECTURE_AND_PLAN.md` (Agents 04, 08, 11, 12, 13 — Architecture & Engineering Planning Lead)
  - `ESTIMATE.md` (Agent 03 — Estimation & Proposal Agent)
- **Review Panel:** Independent Review Council (`R1` Technical Reality Checker, `R2` Financial Reality Checker, `R3` Security Auditor, `R4` Product Quality Auditor, `R5` Devil's Advocate)
- **Overall Council Verdict:** **REJECTED / BLOCKED FOR EXECUTION** — All three documents fail cross-department alignment, violate the project's own sign-off gates, contain critical architectural and financial contradictions, and under-scope engineering effort and compliance risks. **No implementation, client quoting, or cloud provisioning may proceed.**

---

## 1. Individual Reviewer Verdicts (Reviewers 01–05)

### Reviewer 01 — Technical Reality Checker (`R1`)
**Verdict:** **REJECT — Architecture and Estimate describe two incompatible systems.**

1. **Two Different Systems Were Planned:** `ARCHITECTURE_AND_PLAN.md` designs a lean Next.js + PostgreSQL + PgBouncer monolith using **Supabase Auth**, **Postgres FTS (`tsvector` + `pg_trgm`)**, **Postgres Outbox + Cron (no Redis)**, and **Resend** email. `ESTIMATE.md` throws out half that stack and prices **Custom Auth + Redis**, **Typesense/Meilisearch indexing workers**, **Amazon SES + MSG91 SMS + WhatsApp BSP**, and **Cloudflare R2 + Railway/ECS**. Either the Architecture is fiction, or the Estimate is pricing the wrong codebase.
2. **Postgres RLS + PgBouncer Transaction Pooling Collision:** `ARCHITECTURE_AND_PLAN.md` mandates **PgBouncer in Transaction Mode** (`ADR-03`) *and* **PostgreSQL Row Level Security (RLS)** (`Section 5.1`, `Section 8.3`). Transaction pooling wipes session state between transactions, requiring `SET LOCAL` claims on every single transaction, and standard Next.js server drivers using a `service_role` or table-owner connection silently **bypass RLS entirely**. Worse, if Custom Auth (from `ESTIMATE.md`) replaces Supabase Auth, there is zero architecture explaining how custom JWT/Redis sessions populate Postgres RLS `auth.uid()` / GUC claims safely.
3. **Hot-SKU Flash-Sale Lock Pileup (`FR-05` / `Section 4.3`):** Locking `inventory` rows with `SELECT ... FOR UPDATE` works fine at 1–3 orders/sec across diverse SKUs. At `20 checkouts/s` (`Section 6.2`) or `15–30 orders/s` (`Section 2.1`) concentrated on a **single flash-sale SKU**, every concurrent request serializes behind one row lock. Combined with `statement_timeout = 5s` (`R-06`), requests will stack up on PgBouncer, hit timeouts, and trigger cascading `503`/`500` failures.
4. **Silent Failure Mode in Webhook & Outbox State Machines:**
   - `webhook_events` (`Section 4.4`) inserts `'PROCESSING'` inside a DB transaction. If the handler fails after committing `'PROCESSING'` (or crashes mid-flight before updating to `'PROCESSED'`/`'FAILED'`), subsequent gateway retries see an existing non-`PROCESSED` row—and the spec never defines how `'PROCESSING'` timeouts or retries recover, risking permanently stuck orders.
   - `ADR-04` relies on scheduled Cron polling `notification_outbox`, yet specifies `FOR UPDATE SKIP LOCKED` only for reservation expiry (`Section 4.3` step 5), not for `notification_outbox`—meaning overlapping cron ticks or multi-worker runs can send duplicate emails/SMS/WhatsApp messages.
5. **Missing Image Transformation Compute Sizing:** `ESTIMATE.md` includes a *"WebP pipeline"* (`Module 5`) and Cloudflare R2 (`$0` egress), while `ARCHITECTURE_AND_PLAN.md` assumes Next.js + CDN. Neither accounts for the CPU/RAM cost of on-the-fly image resizing (`next/image` / `sharp`) across 50k–100k SKUs and 12 TB/mo bandwidth—at `$550/mo` Scale hosting, un-offloaded image resizing will starve API workers.

**Mandatory Rework:** Reconcile the stack into a single binding ADR set (Auth, Search, Queue/Redis, Storage/Image resizing), specify exact RLS-over-PgBouncer transaction context mechanics (or drop RLS if app-layer RBAC + DB roles handle isolation), add a crash-recovery state transition for `webhook_events`, and benchmark single-SKU lock contention before promising flash-sale burst throughput.

---

### Reviewer 02 — Financial Reality Checker (`R2`)
**Verdict:** **REJECT — Optimistic CAPEX, contradictory OPEX math, and unpriced commercial liabilities.**

1. **The 1,020-Hour CAPEX Is Severely Underestimated:**
   - **Module 4 (`Auth & Accounts`) = 64 hours:** `ESTIMATE.md` explicitly admits custom auth (`Postgres + Redis + OTP`) adds `24–32 hours` over SaaS auth. Subtracting `24–32h` leaves just `32–40 hours` (~4–5 days) to build registration, email/phone OTP, OAuth, session rotation/revocation, Argon2id hashing, brute-force lockouts, **mandatory Admin MFA (`RBAC-03`)**, RBAC middleware, profile/address CRUD, account deletion, *and* **wishlist** (silently added in Estimate). Impossible without cutting security corners.
   - **Module 15 (`QA, Load & Security Testing`) = 96 hours:** Writing unit/integration suites, Playwright E2E flows, concurrency race tests, seeding **2,000,000 synthetic users + 500,000 orders**, running 30-min k6 sustained + flash-sale load tests, performing OWASP ASVS Level 2 security hardening, *and* fixing the defects uncovered in 96 hours total (~12 person-days) is pure fantasy.
   - **20% Buffer (`204 hrs`) Is Already Spent Before Coding Starts:** The buffer is earmarked simultaneously for TRAI DLT delays, Razorpay KYC delays, scope clarifications on 12 unresolved ambiguities (`AMB-01`–`AMB-12`), and bug triage. Realistically, resolving `AMB-01`–`AMB-12` (especially COD, GST e-invoicing, returns, shipping aggregators, and promotions) easily adds **300–550+ hours**, pushing true effort to **1,500–1,800+ hours**.
2. **Launch Tier OPEX (`₹14,586/mo`) Violates the Architecture's Own Backup & Monitoring Specs:**
   - `ESTIMATE.md` budgets **$10/mo (`₹922`) total** for *"Monitoring, Logs & DB Backups/PITR"* at Launch (`Section 3.3`, line 117).
   - Yet `ESTIMATE.md`'s own vendor table (`Section 3.2`, line 99) lists **Sentry Team = $29/mo**, **Better Stack = $24–$30/mo**, and **Supabase 7-day PITR = $100/mo**!
   - Thus, the Launch budget **cannot pay for PITR** (making `ARCHITECTURE_AND_PLAN.md`'s `RPO <= 5 min` and `SRS.md`'s `RPO <= 15 min` physically impossible on Launch infrastructure, where Supabase Pro only offers 24-hour daily backups) and relies on free-tier Sentry/Better Stack cliffs.
3. **Hidden Scale OPEX Explosions (`₹3.90L/mo` Is a Best-Case Floor):**
   - **Log Ingestion & Tracing Bill Shock:** At `150 req/s` average peak (`500–1,500 req/s` bursts), structured JSON logs + OTel traces + Sentry spans (`5M spans` on Sentry Business `$89/mo`) will blow past base quotas. High-volume request logging in Better Stack / Sentry at 12–30M+ requests/month can easily add **₹40,000–₹1,20,000/month** unless aggressively sampled or self-hosted.
   - **Scale DB + HA + PITR:** `ESTIMATE.md` itself admits in `Section 4.4` (line 161) that HA Postgres + Read Replica + 14-day PITR + high IOPS costs **~₹1.2L+/mo**, yet `Section 3.3` only budgets `₹82,953` for DB + part of `₹46,085` for Monitoring/Logs/Backups combined.
   - **Festive Peak (`20L MAU`):** `ESTIMATE.md` sizes Scale OPEX at **6L steady MAU** while noting festive surges hit **20L MAU** (`Section 1`, line 17). A festive month with 3×–5× OTP SMS, WhatsApp alerts, Typesense CPU, and log/span surges will push OPEX toward **₹5.5L–₹7.5L+/mo**—and that's *before* marketing WhatsApp (`₹20.37L/mo` for just 2 broadcasts to 10L users).
4. **Unmodeled Business-Model Costs (COD & Returns):** Because `AMB-03` (COD) and `AMB-04` (Returns) are unresolved, the financial model ignores **Cash-on-Delivery (COD)** fees, COD OTP/IVR verification costs, **15%–30% Return-to-Origin (RTO)** reverse-logistics losses, and refund reconciliation overhead—which routinely dominate Indian D2C P&L far more than cloud hosting.

**Mandatory Rework:** Re-estimate CAPEX after resolving `AMB-01`–`AMB-12`, separate a realistic Auth/Security/QA budget, fix the Launch PITR/monitoring pricing contradiction, model log sampling/ingestion caps, and add explicit COD/RTO unit-economic scenarios before presenting any quote to the Human Founder.

---

### Reviewer 03 — Security Auditor (`R3`)
**Verdict:** **REJECT — Custom Auth shift invalidates the security posture; critical auth, RLS, and anti-abuse gaps remain.**

1. **Managed Auth Safety Claim Broken by Estimate:** `ARCHITECTURE_AND_PLAN.md` justifies its security posture on **Supabase Auth** (*"Proven password hashing, OTP/OAuth, JWT/cookie session management; avoids custom crypto"*). `ESTIMATE.md` silently replaces this with **Custom Auth (Postgres + Redis)** to save MAU fees. Building custom JWT/session issuance, refresh-token rotation, revocation, Argon2id tuning, OTP rate-limiting, TOTP/WebAuthn MFA for admins, and password reset flows under a squeezed 64-hour budget is a **textbook recipe for authentication vulnerabilities (OWASP A07)**.
2. **Sybil Inventory Hoarding Attack (`R-08` Bypass):** Limiting unpaid holds to *"max 2 `PENDING_PAYMENT` orders per user"* (`Section 5.2`, `R-08`) is trivial to defeat during a flash sale if attackers spin up disposable accounts (or use Guest Checkout if `AMB-09` is enabled). Competitors or scalpers can lock 100% of scarce SKU inventory for 15 minutes at zero cost, creating a complete Denial-of-Inventory attack.
3. **Unresolved Privacy & Compliance Exposure (`AMB-11` / `R-05`):**
   - Under India's **DPDP Act 2023** (and GDPR if global), 20 lakh stored customer PII records require explicit consent artifacts, purpose limitation, verifiable grievance/deletion workflows, and **erasure propagation** (or cryptographic anonymization) across `users`, `addresses`, `orders`, `support_tickets`, `admin_audit_logs`, `notification_outbox` JSONB payloads, and **30-day logical backups**.
   - Neither `ARCHITECTURE_AND_PLAN.md` nor `ESTIMATE.md` budgets schema/code for PII anonymization, consent records, or `notification_outbox` payload scrubbing (`notification_outbox` stores `recipient_email` and `payload jsonb` in plaintext!).
4. **Admin Access & Maker-Checker Missing in Implementation Design:**
   - `SRS.md` requires mandatory MFA for internal roles (`RBAC-03`) and flags Maker-Checker for large refunds/bulk imports (`AMB-12`). `ARCHITECTURE_AND_PLAN.md` has **no MFA enrollment/enforcement design**, **no maker-checker approval table/state**, and `admin_audit_logs` has `ip_hash` (good) and `diff_summary`, but no tamper-evidence (e.g., append-only DB role restriction preventing even `service_role` app code from `UPDATE`/`DELETE` on audit logs).
5. **Support Attachment Malware & PII Leakage Risk:** Accepting up to 5 MB support attachments (`Section 5.1`) with MIME + magic-byte checks mitigates basic extension spoofing, but without **asynchronous AV/malware scanning** (e.g., ClamAV) or strict `Content-Disposition: attachment` + isolated storage domain, stored XSS/PDF script payloads remain a risk for Support staff viewing tickets.
6. **Cardholder & UPI Data Boundary (`PCI-DSS SAQ-A`):** Using Razorpay Hosted Checkout / Stripe Elements keeps SAQ-A achievable *only* if zero card fields touch first-party DOM/JS and strict CSP (`script-src`) + Subresource Integrity/headers are enforced. Any custom UPI/card input added later breaks SAQ-A immediately into SAQ-A-EP or SAQ-D.

**Mandatory Rework:** Decide Auth strategy explicitly (if Custom Auth, add dedicated threat modeling, external penetration test budget, and double the auth/MFA engineering hours); enforce DB-level `REVOKE UPDATE, DELETE` on `admin_audit_logs`; design PII anonymization & `notification_outbox` retention purging; and close the Sybil inventory-hoarding vector (e.g., captcha/risk-scoring on reservation, shorter TTLs on hot SKUs, or verified phone/payment-intent gating).

---

### Reviewer 04 — Product Quality Auditor (`R4`)
**Verdict:** **REJECT — Unresolved SRS ambiguities make QA acceptance untestable; missing schema & SLA alignment.**

1. **Untestable Requirements Because 12 Core Behaviors Are `TBD`:** How does QA write Gate 2/Gate 3 Pass/Fail tests (`ARCHITECTURE_AND_PLAN.md` `Section 7`) when:
   - `FR-01` tax metadata is `TBD` (`AMB-02`),
   - `FR-05` taxes/shipping/discounts/guest-checkout are `TBD` (`AMB-02`, `AMB-05`, `AMB-09`, `AMB-12`),
   - `FR-06` payment provider & COD are `TBD` (`AMB-03`),
   - `FR-07` final order states & return/cancellation rules are `TBD` (`AMB-04`),
   - `FR-10` notification channels are `TBD` (`AMB-10`)?
   Writing Playwright E2E and Vitest financial assertions against undefined business rules guarantees churn and false-confidence tests.
2. **SRS Requirements Missing from Architecture Schema:**
   - `FR-08` (`AC-08.2`) requires `low_stock_threshold` configuration and Admin Dashboard low-stock alerts. `ARCHITECTURE_AND_PLAN.md` `Section 4.2` `inventory` table has **only `variant_id`, `on_hand`, `reserved`, `updated_at`**—no `low_stock_threshold` column and no alert table/feed!
   - `FR-07` & `AMB-04` mention returns/refunds and partial cancellations, yet `order_items` and `orders` lack per-item status, returned quantities, refund ledger records, or shipment/tracking tables (notice `Section 1` mentions *"tracking status"*, yet `Section 4.2` has **no `shipments` or `tracking_number` column** anywhere!).
   - `ESTIMATE.md` promises **coupons/discounts**, **GST slabs**, **wishlist**, and **CSV bulk import**—none of which exist in `SRS.md` Functional Requirements (`FR-01`–`FR-11`) or `ARCHITECTURE_AND_PLAN.md` DB Schema (`Section 4.2`), meaning there are zero acceptance criteria for them.
3. **Load Test Plan Fails to Test SRS Peak Targets:** `SRS.md` Section 1.4 proposes `10,000–25,000` peak concurrent users (`100–300 orders/min`), while `ARCHITECTURE_AND_PLAN.md` Section 2.1 models `500–1,500 req/s` bursts (`15–30 orders/s`). Yet `Section 6.2` (`Staging Load Test Plan`) only tests `150 req/s` sustained and `500 req/s` burst—**only 33% of its own modeled flash-sale burst**!
4. **RPO/RTO Targets Drift Across Documents:** `SRS.md` (`NFR-06`) specifies `RPO <= 15 min`, `RTO <= 2 hours`. `ARCHITECTURE_AND_PLAN.md` (`Section 8.5`) silently tightens this to `RPO <= 5 min`, `RTO <= 60 min`, while `ESTIMATE.md` doesn't fund PITR at Launch at all. QA/SRE cannot sign off on DR restore drills when the pass threshold differs by 3× across documents.

**Mandatory Rework:** Freeze `AMB-01`–`AMB-12` first, update `SRS.md` acceptance criteria to cover every promised V1 feature (including coupons/GST/returns/shipments if in scope), add missing DB entities (`shipments`, `refunds`, `discounts`, `low_stock_threshold`), align RPO/RTO targets, and raise k6 burst tests to match the agreed worst-case peak.

---

### Reviewer 05 — Devil's Advocate (`R5`)
**Verdict:** **REJECT — Classic "AI-simulated greenfield perfection" hiding process violations, scope creep, and operational fragility.**

1. **Everyone Ignored the Stop Sign:** `SRS.md` literally starts with **`Status: Draft — Blocked on Client Sign-Off`** and ends (`Section 8`) with: *"Software Architect (`04`) proceeds to ADR & architecture design **only after** blocking ambiguities are cleared."* Yet Architecture (`Agents 04, 08, 11, 12, 13`) AND Estimation (`Agent 03`) **proceeded anyway**, inventing business decisions the client never approved (dual Razorpay+Stripe, no COD, single-merchant, wishlist, coupon engine, WhatsApp/DLT SMS, India INR/GST). If a real client replies *"Actually we need 60% COD, multi-warehouse shipping via Shiprocket, B2B GSTIN invoicing, and mobile apps"*, **50%+ of both documents becomes trash.**
2. **The "Custom Auth Saves ₹6.72L/mo" Trap:** Yes, Supabase Auth / Clerk get expensive at 6L–20L MAU. However, Estimate treats Custom Auth as *"pay ₹60k–₹80k once and it costs ₹0/mo forever."* That ignores:
   - Ongoing security patching, token/CVE response, OAuth provider breaking changes, and brute-force/bot mitigation engineering (which actually consumes **retainer/AMC hours every month**).
   - **Why was the middle ground ignored?** E.g., self-hosted open-source identity (Keycloak / Ory / SuperTokens / Better Auth on dedicated compute), or starting on managed auth with an explicit clean abstraction boundary (`accounts` module) and migrating only *if* the business ever hits 100k+ MAU (95% of new e-commerce builds never reach 20L registered users!). Paying custom-auth risk on Day 1 for a hypothetical 20L user milestone is premature optimization of OPEX at the expense of Day-1 security.
3. **Who Actually Runs This at 20 Lakh Users?** `ESTIMATE.md` models 1.5 Lakh orders/month (`₹18 Cr GMV/month`) and `3-node HA Typesense + Redis + Multi-AZ Postgres + Custom Auth + DLT/WhatsApp + Sentry/Better Stack`, yet assumes a **"lean 3–4 person studio"** builds it in 14–18 weeks and excludes AMC/operations! At `₹18 Cr/month`, a 2-hour checkout outage during a Diwali sale costs **~₹15–₹25 Lakh in lost GMV**. Who is on-call 24/7 with PagerDuty? There is **zero on-call/SRE staffing cost** modeled in OPEX.
4. **Silent Feature Inflation:** Estimate snuck in **Wishlist**, **Coupon/Discount engine**, **Bulk Pricing**, **GST Slabs**, **CSV Import**, **FAQ Pages**, **WhatsApp Utility**, and **DLT SMS**—none of which were requested in `SRS.md` V1 (`Section 1.2`)—while still pretending the total build is only 1,020 hours. This is how projects hit 90% budget spent with checkout half-finished.

**Mandatory Rework:** Enforce the hard gate on `AMB-01`–`AMB-12` before any further architecture or pricing; separate **MVP Launch (Stage 1)** from **Scale Optimizations (Stage 3)** instead of building day-1 custom auth + Typesense HA for 20L hypothetical users; and explicitly price ongoing SRE/on-call operations alongside infrastructure OPEX.

---

## 2. Explicit Contradictions & Gaps Across `SRS.md`, `ARCHITECTURE_AND_PLAN.md`, and `ESTIMATE.md`

### 2.1 Cross-Document Contradiction Matrix

| Area | `SRS.md` | `ARCHITECTURE_AND_PLAN.md` | `ESTIMATE.md` | Severity / Impact |
| :--- | :--- | :--- | :--- | :--- |
| **1. Sign-Off Gate & Scope Lock** | Explicitly **Blocked** until `AMB-01`–`AMB-12` are resolved (`Section 6` & `Section 8`). | Ignored gate; made unilateral choices (no COD, Razorpay+Stripe, single merchant, email-only). | Ignored gate; locked fixed **1,020h / 1,224h** estimate while silently adding unrequested features. | **CRITICAL** — Estimate & Architecture are built on unapproved assumptions. |
| **2. Authentication & Redis** | `NFR-01` requires Argon2id/bcrypt, short-lived tokens, lockouts, mandatory Admin MFA. | Uses **Supabase Auth** (*"avoids custom crypto"*, `Section 3.1`, `8.2`) and **NO Redis** (`ADR-04`). | Rejects Supabase Auth; mandates **Custom Auth (Postgres + Redis)** (`Section 2.1`, `3.3`, `4.1`) in 64h total. | **CRITICAL** — Architecture & Estimate contradict on core identity & cache/state infra. |
| **3. Search Engine** | `FR-02` keyword + filter + sort + pagination; `AMB-08` says SKU count drives Postgres FTS vs. OpenSearch/Meilisearch. | Picks **Postgres `tsvector` + `pg_trgm`** (`ADR-02`) specifically to avoid sync pipelines & extra cost. | Prices **56 hrs** for **Typesense/Meilisearch indexing workers** + **₹2,028–₹41,477/mo** Search SaaS OPEX. | **HIGH** — Double-contradiction on build hours, sync complexity, and OPEX. |
| **4. Notifications & Queues** | `FR-10` channels *"TBD"* (email/SMS/in-app). | **Resend** email only via **Postgres Outbox + Cron** (`Section 3.1`, `ADR-04`). No SMS, no WhatsApp, no DLT. | **Amazon SES** + **MSG91 DLT SMS** + **Meta WhatsApp BSP** via **async queue workers** (56 hrs). | **HIGH** — Missing DLT/WhatsApp architecture, mismatched email vendor, mismatched queue model. |
| **5. Hosting, Storage & Media** | CDN/storage sizing pending `AMB-08`. | Next.js SSR/ISR CDN + **S3/Supabase Storage** (`Section 3.1`). | **Railway Pro / ECS Fargate** + **Cloudflare R2 + CF Pro** + **WebP pipeline** (no image compute sized). | **MEDIUM-HIGH** — Hosting/CDN caching behavior & image resizing compute unaligned. |
| **6. Workload & Traffic Numbers** | DAU: `40k–100k` (2–5%)<br>Normal Conc: `1k–3k`<br>Peak Conc: `10k–25k`<br>Peak Orders: `100–300/min` (`1.7–5/s`) | DAU: `20k–40k` (1–2%)<br>Peak RPS: `50–150 req/s`<br>Orders: `400–1,600/day` (yet `5M/3yr = 4,566/day` in `2.2`!)<br>Burst: `500–1,500 req/s`, `15–30 orders/s` (`900–1,800/min`) | MAU: `6L steady / 20L festive`<br>Peak Conc: `2k–5k`<br>Orders: `1.5L/mo` (`~5,000/day`) | **HIGH** — Peak order rates vary by 6×–11× across docs; load test (`500 req/s`) under-tests Architecture's own `1,500 req/s` burst. |
| **7. RPO / RTO & Backups** | `NFR-06`: **RPO <= 15 min, RTO <= 2 hrs** (Pending Client Approval). | `Section 8.5`: **RPO <= 5 min, RTO <= 60 min** via continuous PITR. | Launch budgets **$10/mo (`₹922`)** for Monitoring + Logs + Backups (Supabase PITR alone is **$100/mo**!). | **CRITICAL** — Launch OPEX cannot deliver the promised RPO in either SRS or Architecture. |
| **8. Payment Gateways & COD** | Provider TBD (`FR-06`), COD vs. Prepaid unresolved (`AMB-03`). | Builds **both Razorpay and Stripe** (`Section 3.1`, `4.2`, `8.2`). | Budgets **Razorpay only** (`Module 8`, `Section 3.2`); ignores Stripe build & multi-currency compliance. | **HIGH** — Architecture builds 2 gateways; Estimate prices 1; SRS hasn't confirmed COD. |
| **9. Unbudgeted vs. Missing Scope** | `FR-08` needs `low_stock_threshold` alerts; `AMB-02` GST invoices; `AMB-04` returns; `AMB-05` shipping; `AMB-12` Maker-Checker. | Missing DB tables/columns for `low_stock_threshold`, `shipments`, `refunds`, `discounts/coupons`, GST HSN/CGST/SGST/IGST, and Maker-Checker. | Silently **adds** Wishlist, Coupons, Bulk Pricing, GST Slabs/PDFs, CSV Import, FAQ Pages—while **omitting** Stripe, Maker-Checker, COD/RTO, Courier APIs, and DPDP erasure engineering. | **CRITICAL** — Schema, SRS, and Estimate describe different feature sets. |
| **10. RBAC Naming Drift** | Role: `Inventory / Order Admin` | Role: `ops_admin` | Generic "Admin Operations Portal" | **LOW-MEDIUM** — Minor drift, must be standardized in a single canonical RBAC spec. |

### 2.2 Detailed Gaps Missed by All Three Documents
1. **No Search Sync / Consistency Design (if Typesense/Meilisearch is used):** Neither document defines how catalog updates, price changes, or out-of-stock transitions stay within `SRS.md`'s `<= 60s` search indexing lag (`NFR-03`) or how deleted/unpublished products are purged from search caches immediately (`AC-01.2`).
2. **No Tax & Invoicing Domain Model:** India GST invoicing (`AMB-02`) requires HSN/SAC codes, seller vs. buyer state detection (`CGST+SGST` vs. `IGST`), B2B `GSTIN` validation, credit notes on refunds/returns, and immutable invoice numbering sequences (`FY26-27/INV/...`). `orders` has only a single flat `tax_minor` integer.
3. **No Shipments / Fulfillment Split Model:** Real e-commerce orders frequently split across packages, partially cancel, or generate return pickups (`AWB`, courier name, tracking URL, pickup/RTO status). `Section 4.2` has zero shipment tables.
4. **No On-Call / SRE / Incident Operations Cost:** `ARCHITECTURE_AND_PLAN.md` lists daily, weekly, monthly, and quarterly maintenance tasks (`Section 8.6`), while `ESTIMATE.md` excludes AMC completely (`Section 2.2`) and budgets ₹0 for human ops/incident response at `₹18 Cr/mo` GMV.

---

## 3. Final Simulation Report (8 Required Questions)

### 1. What is feasible.
- **Modular Monolith Architecture for 20 Lakh Registered Users:** Building a single deployable **Next.js + TypeScript + PostgreSQL + PgBouncer** modular monolith (`src/modules/*`) is technically sound and avoids premature microservices overhead. At realistic conversion of 20 lakh registered accounts to **20k–100k DAU** and **50–150 req/s** typical peak, a well-indexed PostgreSQL database (~30–50 GB over 3 years) with read-heavy CDN/ISR caching is completely feasible.
- **PCI-DSS SAQ-A Minimization:** Offloading card/UPI entry to **Razorpay Hosted Checkout / Stripe Elements** and verifying payments exclusively via server-side HMAC-signed webhooks (`timingSafeEqual`) + idempotency keys is practical and industry-standard.
- **Zero-Egress Object Storage:** Using **Cloudflare R2** + CDN for product media and signed-URL private buckets for invoices/support attachments genuinely eliminates cloud egress bill shocks (saving ₹1.3L–₹1.8L/mo vs. CloudFront/Vercel at 12 TB/mo).
- **Atomic Row-Locked Inventory for Normal Load:** Deterministic `ORDER BY variant_id ASC ... FOR UPDATE` inside short DB transactions (with external gateway HTTP calls strictly *outside* DB locks) reliably prevents double-selling under normal and moderate concurrency.

### 2. What is not feasible.
- **Delivering the Full Scope in 1,020 Base Hours (~14–18 Weeks):** Building all 16 modules *plus* secure Custom Auth (with Redis, OTP, OAuth, Admin MFA, RBAC), Typesense/Meilisearch workers, GST invoicing, coupon/promotion engine, WhatsApp/DLT SMS, 2M-row k6 load testing, Playwright E2E, and OWASP ASVS L2 hardening in **1,020 base / 1,224 buffered hours** is not feasible without severe quality/security compromises.
- **Locking Architecture & Fixed Pricing Before Resolving `AMB-01`–`AMB-12`:** Committing to a 1,224-hour fixed quote while geography, GST invoicing, COD, return policies, shipping couriers, guest checkout, and compliance scope are all `TBD` is commercially and technically unviable.
- **5-Minute RPO / 60-Minute RTO on a ₹14,586/mo Launch Stack:** Promising `RPO <= 5 min` (`ARCHITECTURE_AND_PLAN.md`) or `<= 15 min` (`SRS.md`) while budgeting only `$10/mo (₹922)` for Monitoring + Logs + Backups (`ESTIMATE.md`) is impossible—managed Postgres PITR alone costs ~$100/mo+, and sub-60-min RTO requires tested automation and HA/standby capacity.
- **Handling Heavy Single-SKU Flash-Sale Surges Purely via Pessimistic Row Locks:** `20–30+ orders/sec` hitting **one** hot SKU row via `SELECT ... FOR UPDATE` will cause DB lock-queue timeouts (`statement_timeout = 5s`) and pool saturation unless mitigated by request queuing, pre-sharded stock counters, or edge admission control.

### 3. What needs further research.
- **Client Business Rules (`AMB-01`–`AMB-12`):** Exact COD vs. Prepaid split, RTO mitigation rules, Indian GST e-invoicing/HSN requirements, courier aggregator APIs (Shiprocket/Delhivery/BlueDart), return/exchange rules, and Maker-Checker thresholds.
- **Auth Cost-vs-Risk Sweet Spot:** Compare **Custom Auth** vs. **Self-Hosted Open-Source Auth** (e.g., Better Auth / SuperTokens / Keycloak on dedicated Mumbai compute) vs. **Managed Auth for Launch only** with an interface boundary to migrate above 100k MAU.
- **PgBouncer + RLS + Custom Auth Integration:** Proof-of-concept benchmark verifying how custom session middleware safely sets `SET LOCAL` transaction context through PgBouncer without connection leakage or RLS bypass.
- **Image Optimization & Search Scaling Benchmarks:** Real cost/CPU benchmarks for WebP/responsive resizing at 50k–100k SKUs (`Cloudflare Images` vs. pre-generated variants on upload into R2) and Postgres `tsvector` + `pg_trgm` latency on 100k seeded SKUs before committing to Typesense/Meilisearch Cloud.
- **DPDP Act 2023 Compliance Mechanics:** Concrete engineering pattern for user deletion/anonymization across immutable `orders`, `admin_audit_logs`, `notification_outbox`, and 30-day backup snapshots.
- **Log Volume & Observability Pricing:** Actual log bytes/request at 150–1,500 req/s to size Better Stack / Sentry quotas and sampling rules accurately.

### 4. What is likely to be expensive.
- **Unthrottled Messaging (WhatsApp Marketing & SMS):** Marketing WhatsApp at `₹0.8631/msg + 18% GST` hits **₹20.37 Lakh/month** for just two broadcasts to 10 lakh users; unconstrained order-status SMS adds **₹1.4L–₹1.8L/mo**.
- **Per-MAU SaaS Auth at Scale:** Supabase Auth (`₹1.77L–₹6.72L/mo`), AWS Cognito Essentials (`₹9.63L–₹32.47L/mo`), or Clerk (`₹10.8L–₹38L+/mo`) at 6L–20L MAU.
- **Payment Gateway MDR & COD/RTO Losses:** `2.36%` Razorpay fee on ₹18 Cr GMV is **₹42.48 Lakh/month** (more than 10× the entire server bill); if COD is enabled, 15%–30% RTO forward+reverse shipping losses can eclipse both hosting and MDR.
- **Observability / Log Ingestion at Scale:** High-frequency structured logging + APM spans across 150–1,500 req/s can easily exceed the budgeted `₹46k/mo` monitoring/backup line item unless strictly sampled.
- **Unbudgeted Scope Rework & AMC/On-Call Engineering:** Rebuilding checkout, tax, and order state machines mid-project due to unresolved `AMB-01`–`AMB-12`, plus 24/7 SRE coverage required once GMV scales to ₹2.4 Cr–₹18 Cr/month.
- **Image Egress (if misconfigured):** Serving 12 TB/month through Vercel (`₹1.79L/mo`) or CloudFront pay-as-you-go (`₹1.31L/mo`) instead of zero-egress Cloudflare R2.

### 5. What could cause project failure.
- **Premature Build Against Unconfirmed Assumptions:** Starting sprint 1 before `AMB-01`–`AMB-12` are signed off—resulting in a platform missing COD, GST invoicing, or courier APIs that fails client UAT at launch.
- **Budget & Timeline Exhaustion at 60% Completion:** Relying on the unrealistic 1,020-hour / 64-hour-custom-auth / 96-hour-QA estimate until funds run out before load testing, security hardening, or admin ops are complete.
- **Authentication or Authorization Breach:** Rushing custom auth + Redis + Admin MFA + PgBouncer/RLS in 64 hours, leading to IDOR leaks across 2M user PII records, session hijacking, or admin privilege escalation.
- **Flash-Sale Meltdown & Inventory/Payment Desync:** Single-SKU `FOR UPDATE` lock contention causing checkout timeouts, Sybil `PENDING_PAYMENT` bots exhausting stock, or stuck `'PROCESSING'` webhook events leaving paid customers without confirmed orders.
- **Legal / Regulatory Launch Block (`R-05`):** Going live in India without compliant GST tax invoices (`AMB-02`), TRAI DLT registration, or DPDP Act 2023 consent/deletion workflows.

### 6. What requires human expertise.
- **Client Discovery, Scope Freeze & Commercial Sign-Off:** Negotiating `AMB-01`–`AMB-12`, separating V1 from V2, approving studio hourly rates, and authorizing commercial quotes (`COMPANY_RULES.md` #5).
- **Legal, Tax & Compliance Interpretation:** Validating Indian GST rules (HSN, CGST/SGST/IGST, credit notes), DPDP Act 2023 / GDPR retention & erasure obligations, and PCI-DSS SAQ-A boundary attestation.
- **Security Architecture & Penetration Testing:** Threat modeling custom vs. managed auth, auditing PgBouncer/RLS isolation, reviewing cryptographic webhook/CSRF/upload controls, and conducting manual grey-box VAPT.
- **Third-Party Business Onboarding:** Completing Razorpay/Stripe KYC, TRAI DLT entity/template approvals, Meta WhatsApp Business verification, and negotiating enterprise UPI/card MDR rates.
- **Production Release Governance & Crisis Decisions:** Approving production deployments/migrations, executing disaster recovery cutovers, managing high-severity security incidents, and making architectural trade-offs when budgets or SLAs conflict.

### 7. What can genuinely be automated.
- **CI/CD Quality & Security Gates:** Typechecking (`tsc --noEmit`), linting, secret scanning (Gitleaks), dependency audits (`npm audit`), Vitest security/financial unit tests, Playwright E2E/IDOR suites, and `next build` on every PR.
- **Concurrency & Load Verification:** Seeded database generation, k6 sustained/burst load scripts, and parallel-checkout race-condition tests (`N` concurrent buyers for `M` units -> zero oversell).
- **Idempotent Migrations & Log Redaction Checks:** Expand-and-contract SQL migrations and automated CI assertions verifying zero PII/tokens appear in structured logs.
- **Operational Housekeeping & Monitoring:** Scheduled DB `notification_outbox` retries with exponential backoff/DLQ, stale `PENDING_PAYMENT` reservation expiry (`FOR UPDATE SKIP LOCKED`), daily encrypted backups/PITR, `/api/health` synthetic probes, and threshold alerting.

### 8. What must never be fully autonomous.
- **Destructive Database Operations & Schema Drops:** Production `DROP`/`TRUNCATE`, manual inventory/ledger corrections, or data fixes without human review and immutable audit trails (`COMPANY_RULES.md` #5).
- **Financial & Privilege-Escalation Actions:** Large refunds, bulk price/stock overrides, and creating/modifying `super_admin` or `ops_admin` roles or payment gateway keys (must enforce human Maker-Checker + MFA).
- **Production Deployments & DNS/Infra Provisioning:** Promoting releases to production, spinning up paid cloud tiers, modifying WAF/DNS records, or rotating live payment secrets without explicit Human Founder authorization.
- **Unreviewed Security/Auth Code & Compliance Sign-Off:** Shipping AI-generated authentication, cryptography, RLS policies, or tax-calculation logic directly to production without senior human security/engineering review.
- **Client Commitments & Incident Communications:** Sending pricing proposals, altering client scope (`COMPANY_RULES.md` #3), or issuing breach/outage notices autonomously.

---

## 4. Required Next Actions Before Any Further Work

1. **Halt Architecture & Estimation Revisions Until Client Answers `AMB-01`–`AMB-12`:** Conduct a mandatory requirements sign-off workshop to lock Geography/Currency, GST invoicing, COD vs. Prepaid, Returns/Refunds, Shipping Provider, SLA/RPO/RTO, Peak Concurrency, and Guest Checkout.
2. **Issue One Unified Stack Baseline (Single Source of Truth):** Resolve the Auth (`Custom + Redis` vs. `Managed`), Search (`Postgres FTS` vs. `Typesense`), Queue (`DB Outbox` vs. `Redis Workers`), Payment Gateway (`Razorpay only` vs. `Razorpay + Stripe`), and Notification (`Resend` vs. `SES + MSG91 + WhatsApp`) contradictions across `ARCHITECTURE_AND_PLAN.md` and `ESTIMATE.md`.
3. **Re-Baseline CAPEX & OPEX Honestly:** Remove unrequested silent additions (or move them into `SRS.md` with explicit acceptance criteria), budget realistic hours for Auth/MFA/QA/Load/Security, align Launch/Growth/Scale monitoring & PITR OPEX with actual RPO/RTO commitments, and obtain Human Founder approval before quoting.
