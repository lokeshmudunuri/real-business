# Software Requirements Specification (SRS) — E-Commerce Platform (Simulated Client Project)

- **Project:** `ecommerce_sim` (Stage 8 Simulation)
- **Prepared By:** Agent 02 — Client Requirements Analyst
- **Status:** Draft — **Blocked on Client Sign-Off** (see Section 6: Missing Information & Ambiguities)
- **Standards Referenced:** `company/COMPANY_RULES.md`, `company/templates/software_requirements_specification.md`, `company/templates/risk_register.md`, `company/workflows/requirements_analysis.md`

---

## 1. Purpose, Scope & Workload Realism

### 1.1 Problem Statement
The client requires a scalable e-commerce web/application platform supporting a catalogue, product search, customer accounts, shopping cart, checkout, payment gateway integration, order management, inventory management, notifications, customer support, and an admin dashboard, backed by secure authentication, monitoring, and backups.

### 1.2 Requested Scope (V1 Baseline — Subject to Ambiguity Resolution)
- **Customer-Facing:** Product catalogue, product search, customer accounts, shopping cart, checkout, payment gateway, order tracking, notifications, customer support intake.
- **Internal Operations:** Admin dashboard, inventory management, order management, customer support handling, RBAC-controlled administration.
- **Platform / Cross-Cutting:** Secure authentication, scalable architecture, monitoring, and backups.

### 1.3 Explicitly Unconfirmed / Deferred Until Client Sign-Off
No features have been silently added or removed. The following adjacent capabilities are **not confirmed** in the client brief and must not be built without explicit sign-off:
- Multi-vendor marketplace / seller portals (assumed single-merchant unless client states otherwise).
- Native iOS/Android mobile apps vs. responsive web app / PWA.
- Loyalty points, gift cards, subscription billing, or B2B wholesale pricing.
- Automated GST e-invoicing / ERP sync / multi-warehouse routing.

### 1.4 Workload Realism: Registered Users vs. Concurrent Users
Per `COMPANY_RULES.md` Rule #7, **20 lakh (2,000,000) registered users is total stored accounts, NOT simultaneous concurrent users.** Designing or pricing infrastructure for 2,000,000 concurrent connections would constitute gross over-engineering.

Because the client has not provided traffic analytics, the following **Proposed Baseline Assumptions** are documented for engineering sizing and **must be confirmed by the client**:

| Workload Dimension | Confirmed Client Input | Proposed Engineering Assumption *(Unconfirmed)* | Impacted Components |
| :--- | :--- | :--- | :--- |
| **Total Registered Users** | **2,000,000 (20 lakh)** | 2M rows in user/auth store + address/order history growth | Database storage, indexing, PII backups, GDPR/DPDP retention |
| **Daily Active Users (DAU)** | Not provided | ~2%–5% of registered (~40,000–100,000 DAU) | Analytics, notification volume, session churn |
| **Normal Concurrent Users** | Not provided | ~1,000–3,000 concurrent active sessions | Application tier, cache hit ratio, read replicas |
| **Peak Concurrent Users (Sale/Campaign)** | Not provided | ~10,000–25,000 concurrent users (~100–300 orders/min peak) | Autoscaling, queue buffering, inventory locking, payment rate limits |
| **Testing Limitation** | — | Load tests must state exact simulated concurrency (e.g., 5k / 25k VUs) and cannot be extrapolated to 2M simultaneous users | Performance QA & sign-off |

---

## 2. User Roles & Permissions (RBAC)

> **Guest (Unauthenticated Visitor):** Can browse public catalogue, execute product search, and manage a temporary session cart. Must authenticate before checkout/order placement (unless client explicitly requests Guest Checkout — see `AMB-09`).

| Capability / Resource | Customer | Support | Inventory / Order Admin | Super Admin |
| :--- | :--- | :--- | :--- | :--- |
| **Catalogue (Browse / View)** | Read (Published) | Read (All) | Read / Create / Update / Unpublish | Full |
| **Product Search** | Read (Published) | Read (All) | Read (All) | Full |
| **Customer Profile & Addresses** | Read / Update (Self only) | Read (Masked PII; No password/tokens) | Read (Shipping fields only for fulfillment) | Read / Suspend / Export *(Audit-logged)* |
| **Shopping Cart** | Create / Read / Update / Delete (Self) | No Access | No Access | No Access |
| **Checkout & Payment Initiation** | Execute (Self) | No Access | No Access | No Access |
| **Orders** | Create / Read / Request Cancel (Self) | Read / Update Status (Limited: notes, refund/cancel trigger per policy) | Read / Update Fulfillment & Shipping Status | Full *(Audit-logged)* |
| **Inventory (Stock Counts / SKUs)** | Read Availability Only | Read Only | Read / Update Stock, SKUs, Thresholds | Full *(Audit-logged)* |
| **Payments & Refunds** | View Own Receipts | Initiate Refund Request *(Maker-Checker if above threshold — TBD)* | View Payment Status (No card/UPI secrets) | Configure Payment Keys / View Audit |
| **Customer Support Tickets** | Create / Read / Reply (Self) | Read / Reply / Escalate / Resolve (Assigned or Queue) | Read Order-Linked Tickets | Full / Reassign / SLA Reports |
| **Notifications (Templates / Logs)** | Manage Own Opt-in Preferences | View Delivery Logs for Customer | Trigger Order/Shipping Notifications | Configure Providers & Templates |
| **Admin Dashboard** | No Access | Support Queue & Order Lookup View | Inventory, SKU & Order Fulfillment View | Full Business, Ops & System View |
| **User Roles & RBAC Management** | No Access | No Access | No Access | Create / Modify / Revoke Admin Roles *(MFA Required)* |
| **Monitoring, Backups & System Config** | No Access | No Access | No Access | Read Metrics / Manage Config *(Destructive ops require Human Approval)* |

**RBAC Enforcement Rules:**
- **RBAC-01:** Every protected API endpoint must enforce server-side role and object-ownership checks (deny-by-default); UI hiding alone is insufficient.
- **RBAC-02:** Privilege escalation, role changes, manual inventory overrides, and refund approvals must write immutable audit log entries (`actor_id`, `role`, `action`, `target_id`, `timestamp`, `ip`).
- **RBAC-03:** Internal roles (`Support`, `Inventory/Order Admin`, `Super Admin`) require mandatory Multi-Factor Authentication (MFA).

---

## 3. Functional Requirements & Testable Acceptance Criteria

| ID | Feature | Requirement Description | Testable Acceptance Criteria (Pass/Fail) |
| :--- | :--- | :--- | :--- |
| **FR-01** | **Product Catalogue** | System shall store and display products with categories, attributes/variants, pricing, tax metadata *(TBD)*, media, and stock status. | **AC-01.1:** Given a published product with variants (e.g., size/color), when a user views the PDP, then SKU price, stock status (`In Stock`/`Out of Stock`), and variant options render accurately.<br>**AC-01.2:** Given an unpublished/archived product, when requested by a `Customer`, the API returns `404`/`403` and excludes it from listings. |
| **FR-02** | **Product Search** | System shall allow keyword search, filtering (category, price range, availability), sorting, and pagination across the catalogue. | **AC-02.1:** Given a query matching product title/SKU/tags, search returns relevant published items paginated (e.g., 20/page) with zero unpublished items.<br>**AC-02.2:** Given filters (category + min/max price + in-stock), returned items strictly satisfy all selected predicates; out-of-range queries return empty set with `200 OK` and no server error. |
| **FR-03** | **Customer Accounts** | Customers can register, verify contact channel, log in, manage profile/addresses, view order history, and request account deletion/deactivation. | **AC-03.1:** Registering with an existing email/phone returns a generic safe response or conflict without leaking account internals; duplicate verified accounts are prevented.<br>**AC-03.2:** Customer A requesting Customer B's profile, addresses, or orders receives `403 Forbidden` or `404 Not Found` (IDOR test passes 100%). |
| **FR-04** | **Shopping Cart** | Users can add, update quantity, remove items, persist cart across sessions (when logged in), and validate stock/price at view time. | **AC-04.1:** Adding a SKU with quantity `N > available_stock` is rejected with a clear validation message and does not mutate persisted quantity above available stock.<br>**AC-04.2:** Price displayed in cart is always recalculated server-side from authoritative catalogue pricing, ignoring client-tampered price fields. |
| **FR-05** | **Checkout** | Authenticated customer selects/enters shipping address, reviews server-computed totals (subtotal, shipping, discounts, taxes *TBD*), and places an order with stock reservation. | **AC-05.1:** Two concurrent checkout requests for the **last 1 unit** of a SKU result in **exactly 1** successful reservation/order and **1** clean out-of-stock rejection (zero overselling).<br>**AC-05.2:** Submitting checkout with an idempotency key twice creates **at most 1** order record. |
| **FR-06** | **Payment Gateway** | System integrates with a third-party payment gateway (provider *TBD*) to process payments and verify completion via signed server-side webhooks. | **AC-06.1:** An order transitions to `PAID` **only** upon verified server-to-server webhook/callback signature validation — never solely from a client-side redirect.<br>**AC-06.2:** Invalid or replayed webhook signatures are rejected (`401`/`400`), logged, and leave order payment state unchanged; duplicate valid webhooks are idempotent.<br>**AC-06.3:** Zero raw card numbers/CVV are stored on application servers or logs. |
| **FR-07** | **Order Management** | System tracks full order lifecycle (`PENDING_PAYMENT`, `CONFIRMED`, `PACKED`, `SHIPPED`, `DELIVERED`, `CANCELLED`, `REFUNDED` — final states *TBD*) for customers and admins. | **AC-07.1:** Invalid state transitions (e.g., `CANCELLED` -> `SHIPPED`) are rejected by server state-machine validation with `409 Conflict`.<br>**AC-07.2:** Cancelling an unshipped order atomically restores reserved/deducted inventory and logs the state transition with actor and timestamp. |
| **FR-08** | **Inventory Management** | Inventory/Order Admins can adjust stock levels, manage SKUs, configure low-stock thresholds, and receive low-stock alerts. | **AC-08.1:** Stock count cannot become negative under normal order or admin decrement flows.<br>**AC-08.2:** When `available_stock <= low_stock_threshold`, a low-stock alert event is emitted and visible in the Admin Dashboard within the configured polling/event interval. |
| **FR-09** | **Admin Dashboard** | Role-scoped web dashboard for sales/order summaries, inventory alerts, order fulfillment actions, and support ticket metrics. | **AC-09.1:** `Support` users accessing inventory-edit or system-config routes receive `403 Forbidden`.<br>**AC-09.2:** Dashboard aggregates reflect newly confirmed/cancelled orders accurately without manual DB queries. |
| **FR-10** | **Notifications** | Asynchronous notifications (email/SMS/in-app — channels *TBD*) for account verification, password reset, order confirmation, shipping updates, and support replies. | **AC-10.1:** Order confirmation triggers a queued notification job without blocking checkout HTTP response.<br>**AC-10.2:** Failed provider delivery retries with exponential backoff and routes permanent failures to a dead-letter queue/log without crashing order processing. |
| **FR-11** | **Customer Support** | Customers can raise support tickets/inquiries (optionally linked to an order); Support agents can triage, comment, update status, and escalate. | **AC-11.1:** Customer can create a ticket linked to their own order; linking another user's order ID fails authorization (`403`/`404`).<br>**AC-11.2:** Ticket status transitions (`OPEN` -> `IN_PROGRESS` -> `RESOLVED` -> `CLOSED`) and agent responses are persisted with timestamps and trigger customer notification. |

---

## 4. Non-Functional Requirements (NFRs)

> **Audit Note:** Where the client did not specify numeric SLAs, **Proposed Baselines** are listed as *Pending Client Approval* — not client commitments.

| ID | Category | Requirement & Measurable Target *(Proposed Baselines Marked)* | Verification Method |
| :--- | :--- | :--- | :--- |
| **NFR-01** | **Secure Authentication** | Passwords hashed with Argon2id/bcrypt; short-lived signed session/JWT tokens with secure rotation & revocation; HTTP-only/Secure/SameSite cookies; rate-limiting & lockout on login/OTP/password-reset; mandatory MFA for all Admin/Support roles; OWASP ASVS L2 baseline. | Automated auth tests, SAST/DAST, brute-force & IDOR security test suite. |
| **NFR-02** | **Scalable Architecture** | Stateless application tier supporting horizontal autoscaling; read/write DB separation or connection pooling sized for **2M stored user rows** and **confirmed concurrent load**; distributed cache for catalogue/search/sessions; async job queue for notifications/webhooks. | Load test at agreed concurrency target (e.g., 3k baseline / 25k peak VUs) verifying zero connection exhaustion. |
| **NFR-03** | **Performance / Latency** | *Proposed Baseline:* Catalogue/search API `p95 <= 300ms`; Cart/Checkout API `p95 <= 500ms` (excluding external PG latency); Search indexing lag `<= 60s` after SKU update. | Automated k6/Locust load tests under target VU profile. |
| **NFR-04** | **Availability & SLA** | *Proposed Baseline (Pending Client SLA Sign-Off):* `99.9%` monthly uptime (~43.8 min/month downtime budget) across multi-AZ deployment; graceful degradation if search/notifications fail. | Synthetic uptime probes & chaos/failover test in staging. |
| **NFR-05** | **Monitoring & Observability** | Structured JSON logs (with **zero PII/secrets/payment tokens**), request correlation IDs, RED metrics (Rate, Errors, Duration), DB/queue saturation alerts, and real-time error tracking. | Log-redaction check in CI + alert firing verification on simulated 5xx/latency spike. |
| **NFR-06** | **Backups, RPO & RTO** | *Proposed Baseline (Pending Client Sign-Off):* Automated encrypted daily full + continuous WAL/PITR backups; **RPO <= 15 minutes**, **RTO <= 2 hours**; automated restore drill to isolated environment at least monthly. | Documented restore drill execution verifying checksum & data integrity. |
| **NFR-07** | **Data Protection & Privacy** | TLS 1.2+/1.3 in transit; AES-256 encryption at rest for DB, object storage, and backups; PII minimization and strict client environment isolation (`COMPANY_RULES.md` #4, #6). | TLS/cipher scan + config audit + secret scanning in CI. |

---

## 5. External Integrations & Fallback Behavior

| Integration | Purpose | Current Status | Required Fallback When Unconfigured / Down |
| :--- | :--- | :--- | :--- |
| **Payment Gateway** | Prepaid checkout, refunds, webhook reconciliation | **Provider TBD** (e.g., Razorpay/Stripe/PayU) | Disable prepaid checkout cleanly with user-friendly maintenance message; never mark orders `PAID`; queue/reconcile delayed webhooks via idempotent polling job. |
| **Notification Providers (Email / SMS / Push)** | OTPs, order lifecycle alerts, support updates | **Providers TBD** | Mock/sandbox adapter in non-prod; retry queue with backoff + dead-letter queue in prod; auth OTP failure surfaces clear retry timer without leaking secrets. |
| **Shipping / Logistics Aggregator** | AWB generation, rate calculation, tracking webhooks | **Missing / Unconfirmed** | Manual tracking-number entry by Inventory/Order Admin; flat-rate or free-shipping rule fallback until provider is selected. |
| **Tax / GST Engine** | Tax calculation & compliant invoice PDF generation | **Missing / Unconfirmed** | Block tax-inclusive production billing until jurisdiction and GST/VAT rules are signed off. |

---

## 6. Missing Information, Ambiguities & Open Questions (Client Sign-Off Required)

Per `company/workflows/requirements_analysis.md`, **architecture and implementation sign-off is blocked** until the client clarifies the following items:

| ID | Topic | Ambiguity / Missing Information | Impact if Unresolved |
| :--- | :--- | :--- | :--- |
| **AMB-01** | **Geography, Currency & Localization** | Is this India-only (`INR`, PIN code validation, Indian languages) or Global (multi-currency, multi-country tax/shipping)? | Affects DB schema, payment gateway choice, address validation, and tax engine. |
| **AMB-02** | **GST Invoicing & Tax Rules** | Are prices tax-inclusive or tax-exclusive? Are HSN/SAC codes, CGST/SGST/IGST splits, B2B GSTIN capture, and downloadable GST tax invoices required? | Legal/compliance failure in India if launched without required invoice fields. |
| **AMB-03** | **Payment Methods (COD vs. Prepaid)** | Which payment methods are required: UPI, Credit/Debit Cards, NetBanking, Wallets, EMI/BNPL, **Cash on Delivery (COD)**? Are COD fees/OTP verification/PIN restrictions needed? | COD completely changes order state machine, fraud controls, and refund workflows. |
| **AMB-04** | **Returns, Refunds & Cancellations** | What are cancellation windows, return eligibility windows (e.g., 7/14/30 days), partial returns, damaged-item evidence (photo upload), and refund destination (original source vs. store wallet)? | Direct impact on `FR-07`, `FR-11`, inventory restocking, and payment reconciliation. |
| **AMB-05** | **Shipping Provider & Fulfillment Model** | Which shipping aggregator/courier (e.g., Shiprocket, Delhivery, BlueDart, FedEx)? Single warehouse or multi-warehouse? Free-shipping threshold or weight/distance-based rates? | Blocks checkout total calculation (`FR-05`) and shipment tracking (`FR-07`). |
| **AMB-06** | **SLA, Uptime, RPO/RTO Targets** | What uptime SLA (`99.9%` vs `99.95%`), RPO, and RTO does the client require and budget for? | Drives single-region vs. multi-AZ/multi-region infra cost (`COMPANY_RULES.md` #5). |
| **AMB-07** | **Peak Concurrency & Traffic Profile** | What are expected DAU, peak concurrent users during sales/festivals, and target orders/minute? | Required to validate Section 1.4 assumptions and size load tests accurately. |
| **AMB-08** | **Catalogue Size & Media Specs** | Expected SKU count (e.g., 5k vs. 500k), variant depth, digital vs. physical goods, max image/video sizes? | Drives search engine selection (Postgres FTS vs. OpenSearch/Meilisearch) and CDN/storage sizing. |
| **AMB-09** | **Guest Checkout vs. Login Required** | Can guests check out without registering, or is account registration mandatory? | Impacts `FR-03`, `FR-05`, cart merging, and guest order tracking security. |
| **AMB-10** | **Customer Support Channels & SLA** | Is Support ticket/web-form only, or does it require live chat, WhatsApp integration, or external helpdesk (Zendesk/Freshdesk/Chatwoot)? What response SLA? | Determines build-vs-integrate scope for `FR-11`. |
| **AMB-11** | **Regulatory & Privacy Compliance** | Does Indian DPDP Act, GDPR, or PCI-DSS scope (SAQ-A hosted checkout vs. direct API) apply? What is the data retention/deletion policy? | Escalated to Security Engineer (`11`) to validate compliance controls. |
| **AMB-12** | **Admin Maker-Checker & Promotions** | Do large refunds or bulk price/inventory imports require two-person approval? Are coupon codes/flash-sale timers in V1? | Affects RBAC (`Section 2`) and checkout pricing logic (`FR-05`). |

---

## 7. Risk Register

| ID | Risk Description | Category (Tech/Sec/Cost/Legal) | Likelihood | Impact | Mitigation | Owner |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **R-01** | **Concurrency Misinterpretation:** Sizing infrastructure for 20 lakh simultaneous users instead of 20 lakh registered users causes massive cloud overspend; conversely, under-sizing flash sales causes outages. | Cost / Tech | High | High | Lock realistic concurrency targets in `AMB-07`; implement autoscaling, caching, and load-test at agreed peak VUs before launch. | Requirements Analyst (`02`) / Architect (`04`) |
| **R-02** | **Inventory Overselling Under Race Conditions:** Concurrent checkouts for last remaining SKU units result in confirmed orders without stock. | Tech | Medium | High | Use atomic DB transactions / pessimistic row locks or Redis-backed reservation TTL during checkout (`AC-05.1`); test with concurrent race tests. | Backend Engineer (`06`) |
| **R-03** | **Payment Webhook Spoofing or State Desync:** Client-redirect tampering or dropped webhooks mark unpaid orders as `PAID` or leave paid orders stuck `PENDING`. | Security / Tech | Medium | High | Verify cryptographic webhook signatures server-side (`AC-06.1`), enforce idempotency keys, and run periodic gateway reconciliation jobs. | Backend (`06`) / Security Engineer (`11`) |
| **R-04** | **IDOR / Broken Access Control on Customer & Order Data:** Exposed sequential IDs or weak RBAC leaks PII/orders across 2M user records. | Security | Medium | High | Enforce strict server-side ownership & RBAC checks (`Section 2`), use non-guessable IDs/UUIDs, and run automated IDOR regression tests. | Security Engineer (`11`) / QA (`10`) |
| **R-05** | **Tax / GST & Privacy Non-Compliance:** Launching without confirmed GST invoicing (`AMB-02`) or DPDP/GDPR consent/deletion flows (`AMB-11`) creates legal exposure. | Legal | High | High | Block production launch until `AMB-01`, `AMB-02`, and `AMB-11` are signed off by Human Founder and Security Engineer. | Human Founder / Security Engineer (`11`) |
| **R-06** | **PII / Credential Leakage in Logs or Monitoring:** Logging request bodies, tokens, or customer PII violates `COMPANY_RULES.md` #4. | Security | Medium | High | Enforce structured log redaction filters, CI secret scanning, and masked PII views in Support UI. | DevOps (`09`) / Security Engineer (`11`) |
| **R-07** | **Scope Creep from Unbounded Returns/Shipping/Promos:** Undefined COD, returns, and courier rules (`AMB-03`–`AMB-05`) delay delivery and break estimates. | Tech / Cost | High | Medium | Freeze V1 scope only after client signs off Section 6; defer unapproved workflows (e.g., multi-warehouse, loyalty) to V2. | Requirements Analyst (`02`) / Human Founder |

---

## 8. Sign-Off Gate

- [ ] Client / Human Founder confirms **Section 1.4** concurrency assumptions (`AMB-07`) and **Section 4** SLA/RPO/RTO targets (`AMB-06`).
- [ ] Client resolves **Section 6** open questions (`AMB-01` through `AMB-12`).
- [ ] Security Engineer (`11`) reviews compliance/auth gaps (`AMB-11`, `NFR-01`, `R-04`).
- [ ] Software Architect (`04`) proceeds to ADR & architecture design **only after** blocking ambiguities are cleared.
