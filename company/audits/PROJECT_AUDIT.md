# Existing Project Audit (StampCraft)

- **Codebase:** Next.js `16.5.1` (App Router, Turbopack), React `19.3.1`, TypeScript strict, Tailwind CSS v4, Supabase PostgreSQL/Auth/Storage + local `node:sqlite` fallback.
- **Verification Observed:**
  - `npx tsc --noEmit`: **PASS** (0 errors).
  - `npx vitest run`: **PASS** (`16/16` tests across `tests/security-and-domains.test.ts` and `tests/platform-hardening.test.ts`).
  - `npm run build`: **PASS** (`34/34` routes).
- **Live Supabase Gaps Observed:**
  - `supabase/migrations/202612130001_qr_storage_and_scaling.sql` is **not yet applied** to the live Supabase DB (`qr_assets` returned `404 PGRST205`).
  - App is not yet pushed to GitHub (`main` `662c44f` is local, waiting on interactive `git push origin main`) or deployed to Vercel.
  - Google Wallet, Apple Wallet `.pkpass`, and SMS/WhatsApp remain **NOT TESTED** without external credentials.
