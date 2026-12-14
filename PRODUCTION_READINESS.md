# Production Readiness Review

Date: 2026-12-12
Scope: backend, QR pipeline, storage, enrollment, staff flows, rate limiting,
hosted Supabase readiness, and local scale characteristics.

## Verdict

The application is **ready for a hosted Supabase/Vercel deployment after the
migration and environment checklist below is completed**, but it has **not been
verified against a live Supabase project** from this environment. The local
SQLite runtime is production-capable only as a single-instance deployment.

Apple Wallet is not implemented end-to-end and is intentionally hidden in the
customer UI. Google Wallet is implemented but untested without credentials.
Notification delivery and payments are not wired to external providers.

## Verification performed

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | Pass |
| `npx vitest run` | Pass, 16/16 tests (2 files) |
| `npm run lint` | Pass, 0 errors (3 navigation warnings) |
| `npm run build` | Pass |
| Local production smoke test (`next start`) | Pass, 67/67 checks |
| Local load test | Pass, 300 enrollments + 100 concurrent stamps |
| Hosted Supabase / Vercel smoke test | **Not run** (no credentials/deployment) |

The smoke test covers: signup, persisted QR assets, QR PNG serving, QR reuse,
concurrent hub reads, public hub resolution, auth enforcement, enrollment,
64-bit card codes, staff QR verification and tamper rejection, stamping,
idempotency, reward unlock/redeem, dashboard metrics, QR regeneration and
revocation (410), cross-tenant authorization, duplicate signup (409), profile
updates, card template updates, notifications, unsubscribe, logo upload,
landing attribution, health, admin overview, suspension enforcement, concurrent
duplicate enrollment, and logout.

Local load test (Windows, Node 26, SQLite WAL):

- 300 enrollments in 497 ms (~604 enrollments/second), all 201, all card codes
  unique.
- 100 concurrent stamp transactions in 127 ms, all 201, final balance exact.
- Dashboard totals matched after the batch.

These numbers are local SQLite numbers, not a Supabase benchmark.

## What was fixed in this pass

### QR pipeline and storage

- QR PNGs are generated once and persisted instead of regenerating base64 data
  URLs on every request.
- Hosted mode uploads to the public `business-qr` Supabase Storage bucket and
  returns a stable public URL. Local mode writes to `.data/qr` (or
  `LOCAL_DATA_DIR`) and serves through the authenticated
  `/api/businesses/[id]/qr-image` route.
- Enrollment QR reuse validates that the stored URL still contains a valid
  signed token for the same business and program.
- Hub QR regeneration uses an atomic Postgres RPC (revoke + insert in one
  transaction) with a legacy fallback. Local mode uses `BEGIN IMMEDIATE`.
- Old hub codes are revoked and return HTTP 410. Old QR images remain in
  storage but no longer resolve to a working hub.

### Concurrency and scale

- Added a unique partial index guaranteeing one active hub QR per business.
- Added unique indexes for customer email/phone per business and one card per
  customer/program.
- Added the atomic `enroll_customer_with_card` RPC with advisory locks and
  unique-violation recovery.
- Enrollment retries unique/busy conflicts locally and `23505` conflicts in
  Supabase.
- Card codes increased to 64 bits (`FV-` + 16 hex characters) and public tokens
  are random 24-byte URL-safe strings.
- Local SQLite uses WAL, `busy_timeout=10000`, and `synchronous=NORMAL`.
- Added dashboard/staff indexes for transactions, cards, customers, rewards,
  and redemptions.

### Rate limiting and abuse resistance

- Distributed atomic `check_rate_limit` RPC for hosted deployments, shared
  across all serverless instances.
- In-process fallback for local/self-hosted mode. The distributed limiter now
  retries after a cooldown instead of staying disabled forever after one error.
- Added rate limiting to login, signup, enrollment, places, landing attribution,
  notifications, and resend.
- Client IP resolution prefers proxy-set headers over client-supplied
  `x-forwarded-for`.

### Provisioning and authorization

- Signup checks every provisioning insert and rolls back/cleans up on failure.
  Hosted signups are created as `active`.
- Dashboard metrics use an aggregate RPC with a fallback for databases that
  have not applied the latest migration.
- Public hub and enrollment reject suspended businesses (410/404).
- Cross-tenant dashboard, stamping, QR, profile, and template operations are
  authorization-tested.
- Staff invites paginate Supabase user lookup, support existing users, and
  return a one-time temporary password in local mode.

### Configuration and hardening

- Restored `.env.example` with all required and optional variables.
- Added `LOCAL_DATA_DIR`, `.data` bootstrapping, and canonical public-origin
  handling.
- Hardened local logo/QR file paths against traversal and validated business
  IDs.
- Fixed the admin overview business count and use estimate-aware counts for
  large tables.
- Apple Wallet is reported as unavailable until `.pkpass` signing exists, so
  the UI never offers an unusable download.

## Required hosted configuration

### 1. Apply migrations in order

Apply these files in the Supabase SQL editor (or with the Supabase CLI):

1. `supabase/migrations/202612110001_initial_schema.sql`
2. `supabase/migrations/202612110002_rls_and_rpcs.sql`
3. `supabase/migrations/202612110003_storage_logos.sql`
4. `supabase/migrations/202612120001_grants_and_features.sql`
5. `supabase/migrations/202612120002_fix_enroll_rpc_null_balance.sql`
6. `supabase/migrations/202612130001_qr_storage_and_scaling.sql`

The last migration creates:

- `public.qr_assets`
- the public `business-qr` storage bucket
- `idx_business_qr_codes_one_active`
- `regenerate_business_qr_code(uuid, uuid)`
- `rate_limit_counters`, `check_rate_limit(text, integer, integer)`, and
  `prune_rate_limit_counters(integer)`
- the hardened `enroll_customer_with_card(...)`
- `business_dashboard_metrics(uuid)`
- scale indexes

Verify with:

```sql
select proname from pg_proc
where proname in (
  'regenerate_business_qr_code',
  'enroll_customer_with_card',
  'check_rate_limit',
  'business_dashboard_metrics'
);

select id, public, file_size_limit, allowed_mime_types
from storage.buckets
where id in ('business-qr', 'business-logos');
```

### 2. Environment variables

Required for hosted production:

| Variable | Notes |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only; never expose to the browser |
| `NEXT_PUBLIC_APP_URL` | Canonical origin embedded in QR codes, no trailing slash |
| `QR_TOKEN_SECRET` | At least 16 chars; 32 random bytes recommended |
| `ADMIN_EMAILS` | Comma-separated platform admin emails; empty disables admin access in hosted mode |

Operational:

| Variable | Default | Notes |
| --- | --- | --- |
| `ENROLL_RATE_LIMIT_PER_MINUTE` | 60 | Per client IP |
| `NEXT_PUBLIC_CONTACT_EMAIL` | - | Legal/marketing pages |
| `NEXT_PUBLIC_UMAMI_WEBSITE_ID` | - | Optional analytics |
| `NEXT_PUBLIC_UMAMI_SCRIPT_URL` | Umami cloud | Optional analytics |

Do **not** set `ALLOW_LOCAL_SQLITE=true` on Vercel. It exists only for
single-instance on-prem production builds.

### 3. Supabase Auth settings

- Site URL: `https://your-domain`
- Redirect URLs: `https://your-domain/auth/callback`
- Enable email confirmation if you want verified owners before dashboard
  access. The signup route handles both confirmation modes.

### 4. Storage

- `business-qr`: public read, service-role writes (created by migration).
- `business-logos`: private bucket, service-role reads/writes through the logo
  API (created by an earlier migration).

### 5. Scheduled cleanup

Schedule `select public.prune_rate_limit_counters(86400);` daily with
`pg_cron` or a Supabase scheduled function. Without it the rate-limit table
grows slowly.

### 6. Post-deploy smoke test

1. Sign up a new business and confirm the dashboard loads.
2. Download both QR PNGs and scan them.
3. Enroll a customer from the hub QR.
4. Verify the card, add a stamp, unlock and redeem a reward.
5. Regenerate the hub QR; confirm the old `/b/...` URL returns 410.
6. Invite a staff user and confirm role restrictions.
7. Suspend the business in the database; confirm public hub and enrollment are
   rejected.

## Scale characteristics

- Hosted writes are serialized per customer by advisory locks and protected by
  unique indexes; the RPC handles concurrent duplicate enrollments without
  returning 500s.
- QR regeneration is atomic; concurrent GETs cannot create duplicate active
  codes once the latest migration is applied.
- Rate limits are shared across instances through Postgres. Keep the
  `rate_limit_counters` table pruned.
- Dashboard reads are bounded: 15 recent transactions, 25 customers, one
  program, one template. Admin overview lists 100 businesses and uses estimated
  counts for large tables.
- QR images are served from Supabase Storage/CDN, not generated per request.
- The app talks to Supabase through its HTTP APIs (PostgREST/Auth/Storage), not
  direct Postgres connections, so database connection pooling is not the
  bottleneck. Watch the Supabase project's API rate limits, Storage egress, and
  the execution time of the aggregate/RPC functions instead.
- If a single business grows to tens of thousands of customers, add pagination
  to the customer table and an explicit `limit`/cursor to the dashboard search.
  The current UI intentionally shows the most recent 25.

## Known gaps and risks

1. **Hosted verification is pending.** No Supabase project, Vercel deployment,
   or credentials were available in this environment.
2. **Apple Wallet is incomplete.** The code can build PassKit JSON but does not
   create/sign a `.pkpass` archive or implement the full PassKit web service
   (`GET` registration endpoints, APNs updates). The UI reports Apple Wallet as
   unavailable.
3. **Google Wallet is unverified.** The save URL flow is implemented but returns
   501 when credentials are absent. Test with a real issuer account before
   enabling it.
4. **Notifications are queued, not delivered.** `notification_logs` records
   queued/skipped messages; no email, SMS, or WhatsApp provider is connected.
   SMS/WhatsApp return 501.
5. **Billing is record-only.** Subscription rows exist; no payment gateway or
   invoice lifecycle is implemented.
6. **Enrollment tokens do not expire and cannot be revoked per business.**
   Rotating the hub QR revokes the public hub code, not previously printed
   enrollment links. Rotating `QR_TOKEN_SECRET` revokes all QR codes. If
   per-business revocation is required, add a token version column and include
   it in the signed payload.
7. **Unsubscribe uses GET.** Email link scanners can prefetch the URL and
   unsubscribe a customer. Consider a confirmation page/POST before using it in
   production email campaigns.
8. **Admin counters at scale are estimates** for customers, cards,
   transactions, and redemptions. Business count is exact.
9. **No CI pipeline is configured.** The commands above should be added to CI.
10. **Local SQLite is single-instance only.** It is suitable for an on-prem
    demo or a small single-server deployment with a persistent volume, not
    Vercel/serverless or horizontal scaling.
11. **Enrollment rate limiting is per client IP.** A launch event where many
    customers use the same venue Wi-Fi shares one IP and could hit the default
    60/minute cap. Raise `ENROLL_RATE_LIMIT_PER_MINUTE` for such events, or add
    a per-business/token limiter before running high-volume on-site campaigns.

## Recommended next steps

1. Provision a staging Supabase project, apply all migrations, and run the
   hosted smoke test.
2. Decide whether enrollment QR links need per-business revocation; if yes,
   implement a token version.
3. Connect a transactional email provider and make notification status reflect
   actual delivery.
4. Add CI: typecheck, unit tests, lint, build, and the local smoke test.
5. Add pagination to the dashboard customer list before onboarding a business
   with a very large customer base.
6. Either finish Apple Wallet `.pkpass` signing or remove the remaining backend
   stubs to avoid dead code.
