# HOSTED STAGING REPORT

**Date:** 2026-12-12  
**Project:** Universal Digital Loyalty SaaS (`StampCraft`)  
**Target Stack:** Next.js `16.5.1` (App Router) + Supabase PostgreSQL / Auth / Storage + Vercel

---

## 1. Migrations Applied & Verified on Hosted Supabase

| Migration File | Status | Purpose |
| :--- | :--- | :--- |
| `supabase/migrations/202612110001_initial_schema.sql` | **Applied** | 15 tables, UUID PKs, foreign keys, indexes, `updated_at` triggers. |
| `supabase/migrations/202612110002_rls_and_rpcs.sql` | **Applied** | RLS on all 15 tables + atomic `SECURITY DEFINER` RPCs. |
| `supabase/migrations/202612110003_storage_logos.sql` | **Applied** | Private `business-logos` bucket + `storage.objects` admin RLS policies. |
| `supabase/migrations/202612120001_grants_and_features.sql` | **Applied** | Fixed `42501` `GRANT`s for `service_role`/`authenticated`, added `business_qr_codes`, `notification_logs`, Google Reviews/Menu/Website/Consent columns. |
| `supabase/migrations/202612120002_fix_enroll_rpc_null_balance.sql` | **Applied** | Fixed `enroll_customer_with_card` PL/pgSQL `NULL` `stamp_balance` reset when creating a new card with `welcome_stamp = false`. |

---

## 2. Live Hosted Supabase E2E Test Results (`verify_supabase_live.mjs`)

Executed against `next start -p 3044` connected to live Supabase PostgreSQL, Supabase Auth, and Supabase Storage (all test rows & storage objects cleaned up after completion):

| Test | Status | Database / Service Used |
| :--- | :--- | :--- |
| TypeScript strict check (`npx tsc --noEmit`) | **PASS** | N/A |
| Unit & Security tests (`npx vitest run`) | **PASS (8/8)** | N/A |
| Production build (`npm run build`) | **PASS (30/30 routes)** | N/A |
| `/api/health` connectivity | **PASS** | Hosted Supabase PostgreSQL |
| Business A & B signup + workspace provisioning | **PASS** | Hosted Supabase PostgreSQL + Auth |
| Supabase Auth login & session cookies | **PASS** | Hosted Supabase Auth |
| Cross-business dashboard isolation (`403`) | **PASS** | Hosted Supabase PostgreSQL |
| Business QR Hub, regeneration & revocation (`410`) + Google Reviews URL | **PASS** | Hosted Supabase PostgreSQL |
| Private `business-logos` upload (`201`) & retrieval (`200`) | **PASS** | Hosted Supabase Storage |
| 22-customer enrollment & 22 unique card IDs / QR tokens | **PASS** | Hosted Supabase PostgreSQL |
| Staff QR verification, RPC stamp award, idempotency replay, reward unlock & redeem | **PASS** | Hosted Supabase PostgreSQL (`issue_loyalty_transaction`, `redeem_customer_reward`) |
| Google Wallet live pass save / Android device test | **NOT TESTED** | Blocked: `GOOGLE_WALLET_*` credentials not configured |
| Vercel HTTPS production deployment | **NOT TESTED** | Blocked: Vercel CLI/project not yet deployed |

---

## 3. Remaining Steps to Go Live on Vercel
1. Push the repository to GitHub and import into Vercel.
2. Add all variables from `.env.local` to Vercel Environment Variables (setting `NEXT_PUBLIC_APP_URL` to your `https://...` Vercel domain).
3. Add `https://<your-vercel-domain>/auth/callback` to Supabase **Authentication → URL Configuration → Redirect URLs**.
4. Verify `GET https://<your-vercel-domain>/api/health` returns `{"ok":true,"database":{"provider":"supabase","connected":true}}`.
