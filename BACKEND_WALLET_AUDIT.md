# BACKEND, QR UNIQUENESS & WALLET INTEGRATION AUDIT

**Audit Date:** 2026-12-11  
**Target:** Universal Digital Loyalty SaaS (`StampCraft`)  
**Auditors:** Senior Backend & QA Engineering Audit  
**Scope:** Architecture, Persistence, QR Uniqueness (22 customers), Security, Transaction Integrity, Apple Wallet, Google Wallet, Location Notifications, and Hosting Infrastructure.

---

## Phase 1 — Existing Architecture Inspection

1. **Frontend Framework & Deployment Status**
   - **Framework:** Next.js `16.5.1` (App Router, Turbopack, `cacheComponents`), React `19.3.1`, TypeScript strict mode, Tailwind CSS v4.
   - **Deployment Status:** Running locally (`localhost`); **not yet deployed** to Vercel or any hosted environment.

2. **Existing Backend / API Routes (20 Route Handlers)**
   - `src/app/api/landing/route.ts` (`POST`)
   - `src/app/api/places/route.ts` (`POST`)
   - `src/app/api/auth/signup/route.ts` (`POST`)
   - `src/app/api/auth/login/route.ts` (`POST`)
   - `src/app/api/auth/logout/route.ts` (`POST`)
   - `src/app/api/me/businesses/route.ts` (`GET`)
   - `src/app/api/cards/template/route.ts` (`PUT`)
   - `src/app/api/businesses/[businessId]/dashboard/route.ts` (`GET`)
   - `src/app/api/businesses/[businessId]/enrollment-qr/route.ts` (`GET`)
   - `src/app/api/businesses/[businessId]/profile/route.ts` (`PATCH`)
   - `src/app/api/businesses/[businessId]/staff/route.ts` (`POST`)
   - `src/app/api/enroll/route.ts` (`POST`)
   - `src/app/api/c/[publicToken]/route.ts` (`GET`)
   - `src/app/api/c/[publicToken]/wallet/apple/route.ts` (`POST`)
   - `src/app/api/c/[publicToken]/wallet/google/route.ts` (`POST`)
   - `src/app/api/staff/verify-card/route.ts` (`POST`)
   - `src/app/api/staff/transactions/route.ts` (`POST`)
   - `src/app/api/staff/redeem/route.ts` (`POST`)
   - `src/app/api/admin/overview/route.ts` (`GET`)
   - `src/app/api/wallet/apple/v1/devices/[deviceLibraryIdentifier]/registrations/[passTypeIdentifier]/[serialNumber]/route.ts` (`POST`, `DELETE`)

3. **Real Database Connection & Persistence**
   - **Local Mode (Active Now):** Connected to a real on-disk SQLite database via Node.js 26 built-in `node:sqlite` at `.data/loyalty.db` (`WAL` mode, `PRAGMA foreign_keys = ON`). Verified `.data/loyalty.db`, `loyalty.db-shm`, and `loyalty.db-wal` on disk.
   - **Hosted Mode (Configured via Migrations, Inactive Locally):** Supabase PostgreSQL migrations exist in `supabase/migrations/202612110001_initial_schema.sql` (15 tables) and `supabase/migrations/202612110002_rls_and_rpcs.sql` (RLS + 3 atomic `SECURITY DEFINER` RPCs).
   - **Persistence Across Refresh & Restart:** **PASS** — Verified by killing and restarting `next start -p 3022`, logging out/in, and querying `.data/loyalty.db` directly via `DatabaseSync`.

4. **Storage Provider Status**
   - `.env.local` is **absent** (only `.env.example` exists). `isSupabaseConfigured()` returns `false`, so Supabase PostgreSQL, Supabase Auth, and Supabase Storage are **not active** in the current local runtime. Business logos uploaded in the UI are currently cropped to `192×192` PNG data URLs stored in `card_templates.config`.

5. **Required Environment Variables (Names Only — No Secrets Exposed)**
   - **Core Supabase:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
   - **Security & App:** `NEXT_PUBLIC_APP_URL`, `QR_TOKEN_SECRET`, `ADMIN_EMAILS`
   - **Analytics (Optional):** `NEXT_PUBLIC_UMAMI_WEBSITE_ID`, `NEXT_PUBLIC_UMAMI_SCRIPT_URL`
   - **Apple Wallet (Optional):** `APPLE_WALLET_PASS_TYPE_ID`, `APPLE_WALLET_TEAM_ID`, `APPLE_WALLET_CERT_PEM_BASE64`, `APPLE_WALLET_KEY_PEM_BASE64`, `APPLE_WALLET_WWDR_PEM_BASE64`, `APPLE_WALLET_APNS_KEY_ID`
   - **Google Wallet (Optional):** `GOOGLE_WALLET_ISSUER_ID`, `GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_WALLET_PRIVATE_KEY`

6. **Apple & Google Wallet Status Summary**
   - **Google Wallet:** **Partial Real Implementation** (RS256 JWT `savetowallet` signing + `LoyaltyClass`/`LoyaltyObject` payload + `wallet_passes` persistence in Supabase), **untested** without credentials/Android device, and **missing** post-transaction object update calls.
   - **Apple Wallet:** **Partial / Incomplete** (generates `pass.json` + device registration `POST`/`DELETE` in Supabase), **missing** `.pkpass` ZIP + PKCS#7 binary signing, `GET` pass delivery endpoints, and APNs push notifications.

---

## Phase 2 & 3 — QR Uniqueness, Security & Complete Loyalty Transaction Results

Executed automated E2E audit suite (`audit_phase2_3.mjs`) against `next start -p 3022` backed by `.data/loyalty.db` plus unit tests (`tests/security-and-domains.test.ts`).

| Test | Status | Evidence |
| :--- | :--- | :--- |
| Enroll 22 test customers for Business A | **PASS** | `POST /api/enroll` returned `201` for 22/22 customers (`cust1..cust22`). |
| Unique card IDs & card codes | **PASS** | `new Set(cardId).size === 22`, `new Set(cardCode).size === 22` (`FV-XXXXXXXX`). |
| Unique public tokens & QR scan tokens | **PASS** | `new Set(publicToken).size === 22`, `new Set(staffScanToken).size === 22` (HMAC-SHA256 signed). |
| QR token cannot access another customer's card | **PASS** | `POST /api/staff/verify-card` with Customer 1's `staffScanToken` returned `card.id === enrolled[0].cardId !== enrolled[1].cardId`. |
| Invalid or modified QR token rejected | **PASS** | Tampering last 2 chars of `staffScanToken` returned `403` (`Invalid customer card QR token`). |
| Idempotency key prevents duplicate stamp award | **PASS** | Replaying `POST /api/staff/transactions` with `audit-idem-1-*` returned `200` with `duplicate: true` and `stampBalance: 1` (unchanged). |
| Cross-business isolation (Business B → Business A) | **PASS** | `GET /api/businesses/[A]/dashboard` and `POST /api/staff/transactions` using Business B's cookie returned `403`. |
| Unauthenticated user cannot award stamps | **PASS** | `POST /api/staff/transactions` without session cookie returned `401`. |
| Complete flow: enroll → scan → stamp → unlock → redeem | **PASS** | `0 → 1 → 4` stamps unlocked reward (`unlockedRewardId`), `POST /api/staff/redeem` deducted `4 → 0` stamps (`201`). |
| Persistence across server restart & logout/login | **PASS** | After `taskkill` + server restart + `POST /api/auth/login`, SQLite `loyalty.db` confirmed `22` customers, `3` ledger rows (`loyalty_transactions`), and `1` `redemptions` row. |
| Wallet pass update after transaction | **NOT IMPLEMENTED** | No APNs or Google Wallet REST update is triggered after `issue_loyalty_transaction` or `redeem_customer_reward`. |

---

## Phase 4 — Apple Wallet Audit

| Capability | Status | Findings |
| :--- | :--- | :--- |
| 1. `.pkpass` archive generation | **NOT IMPLEMENTED** | `POST /api/c/[publicToken]/wallet/apple` returns JSON (`passJson`), not a zipped `.pkpass` bundle with `manifest.json`, `signature`, and PNG assets. |
| 2. Pass signing with Apple Pass Type ID cert | **NOT IMPLEMENTED** | Env vars are checked in `isAppleWalletConfigured()`, but PKCS#7 detached signing is not implemented. |
| 3. Pass serial number & authentication token | **IMPLEMENTED** | `serialNumber` (`card.id`) and `authToken` (40-hex random) are generated and stored in Supabase `wallet_passes`. |
| 4. Pass download & install on real iPhone | **NOT TESTED** | No Apple Developer Pass Type ID certificate or physical iPhone available. |
| 5. Apple Wallet web service registration endpoints | **PARTIAL** | `POST` and `DELETE` device registration routes exist; `GET .../registrations/[passTypeId]` and `GET .../passes/[passTypeId]/[serial]` are **NOT IMPLEMENTED**. |
| 6. Device registration & push-token storage | **IMPLEMENTED** | Stores `push_token` in Supabase `wallet_passes` (missing `wallet_passes` table in local SQLite). |
| 7. APNs pass update notifications | **NOT IMPLEMENTED** | No APNs HTTP/2 push client exists. |
| 8. Updated pass delivery after stamp/redemption | **NOT IMPLEMENTED** | No pass-rebuild or `GET` pass endpoint exists. |

---

## Phase 5 — Google Wallet Audit

| Capability | Status | Findings |
| :--- | :--- | :--- |
| 1. Google Wallet issuer configuration | **IMPLEMENTED** | Validates `GOOGLE_WALLET_ISSUER_ID`, `GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_WALLET_PRIVATE_KEY`. |
| 2. Service account authentication | **IMPLEMENTED** | Signs RS256 JWT (`savetowallet`) with service account private key. |
| 3. `LoyaltyClass` creation | **IMPLEMENTED** | Embedded in JWT `payload.loyaltyClasses` (`${issuerId}.${programId}`). |
| 4. Individual `LoyaltyObject` per customer | **IMPLEMENTED** | Embedded in JWT `payload.loyaltyObjects` (`${issuerId}.${cardId}`). |
| 5. Unique object IDs | **IMPLEMENTED** | Derived from unique UUID `customer_cards.id`. |
| 6. Save-to-Google-Wallet link generation | **IMPLEMENTED** | Returns `https://pay.google.com/gp/v/save/<jwt>` from `POST /api/c/[publicToken]/wallet/google`. |
| 7. Pass installation on real Android device | **NOT TESTED** | No Google Wallet issuer credentials or physical Android device available. |
| 8. Updating `LoyaltyObject` after transaction | **NOT IMPLEMENTED** | No Google Wallet REST API `PATCH` call or `background_jobs` worker runs after stamps/redemptions. |
| 9. Location config for nearby notifications | **NOT IMPLEMENTED** | `locations` array is not populated on `LoyaltyClass` / `LoyaltyObject`. |

---

## Phase 6 — Location Notification Audit

- **Business Coordinates Storage:** `business_locations` in Supabase (`202612110001_initial_schema.sql`) includes `address`, `latitude`, and `longitude`, populated via `/api/places` (OpenStreetMap Nominatim). Local SQLite `business_locations` currently only stores `name` (missing `address`, `latitude`, `longitude`).
- **Google Wallet Merchant Locations:** **NOT IMPLEMENTED** — `locations: [{ latitude, longitude }]` is not attached to `loyaltyClasses` or `loyaltyObjects`.
- **Apple Pass Location Relevance:** **NOT IMPLEMENTED** — `locations: [{ latitude, longitude, relevantText }]` is not attached to `pass.json`.
- **OS & Permission Boundaries:** Location relevance notifications are controlled by iOS (Location Services + Lock Screen) and Android/Google Wallet; entering a store **never** automatically awards stamps or points.

---

## Phase 7 — Infrastructure & Security Audit

### Missing for Hosted Staging / Production
1. **Hosted Database & Auth:** Provision Supabase project, apply `202612110001_initial_schema.sql` and `202612110002_rls_and_rpcs.sql`, and set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
2. **Object Storage:** Create a Supabase Storage bucket (e.g., `business-logos`) instead of storing base64 data URLs inside `card_templates.config`.
3. **Secrets & HTTPS:** Deploy to Vercel with HTTPS, set `NEXT_PUBLIC_APP_URL`, `QR_TOKEN_SECRET` (32+ chars), and `ADMIN_EMAILS`.
4. **Error Logging & Monitoring:** Add structured server error tracking (e.g., Sentry) and Vercel Analytics/Umami.
5. **Background Retry Worker:** Implement a cron/worker (Vercel Cron → `/api/jobs/process`) reading `background_jobs` to retry Apple APNs and Google Wallet `PATCH` updates.
6. **Backups:** Enable Supabase automated daily backups / Point-in-Time Recovery (PITR).

### Security Vulnerabilities & Gaps
- **Medium (P1):** `src/lib/security/rate-limit.ts` uses an in-memory `Map` and trusts `x-forwarded-for`; on multi-instance serverless, rate limits are per-instance and spoofable without trusted proxy configuration.
- **Medium (P1):** `src/app/api/businesses/[businessId]/dashboard/route.ts` sums `loyalty_transactions.stamps_delta` in Node.js memory instead of a SQL `SUM()` RPC; will degrade as transaction volume grows.
- **Low (P2):** `local-sqlite.ts` lacks `wallet_passes`, `background_jobs`, and `business_locations.latitude/longitude` columns present in the Supabase schema.

---

## Phase 8 — Prioritized Fixes & Staging Deployment Steps

### Prioritized Fixes
- **P0 (Launch Blockers):**
  1. Provision Supabase + Vercel `.env` and run live RLS/RPC smoke tests against hosted PostgreSQL.
  2. Replace in-memory `SUM` in `/api/businesses/[businessId]/dashboard` with a PostgreSQL aggregate RPC.
- **P1 (Wallet & Scale):**
  1. Implement `.pkpass` ZIP + PKCS#7 signing (`manifest.json` + `signature`) and Apple `GET` pass/serial endpoints.
  2. Enqueue `background_jobs` on `issue_loyalty_transaction` & `redeem_customer_reward` to push APNs & Google Wallet REST `PATCH` updates.
  3. Map `business_locations` (`latitude`, `longitude`, `nearbyMessage`) into Apple `pass.json` `locations` and Google `LoyaltyClass` `locations`.
- **P2 (Polish & Hardening):**
  1. Move uploaded logos from `data:image/png` JSON strings to Supabase Storage.
  2. Add Sentry error monitoring and Upstash/Supabase-backed rate limiting if abuse occurs.

### Exact Steps to Deploy Staging & Test on Real Devices
1. Create a Supabase project and run `supabase/migrations/202612110001_initial_schema.sql` then `202612110002_rls_and_rpcs.sql`.
2. Deploy the Git repository to Vercel and configure all required environment variables from `.env.example`.
3. Verify `https://<staging-domain>/signup` → email verification → `/dashboard` → `/enroll` on a phone → `/staff` scan.
4. Add Apple Pass Type ID certs + Google Wallet Service Account keys to Vercel env vars and test pass installation on a physical iPhone and Android device.
