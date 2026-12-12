# BUILD_STATUS.md

Last Updated: 2026-12-11

## Completed
- **Scaffold & Stack**: Next.js 16.5.1 (App Router, Turbopack), React 19, TypeScript strict mode, Tailwind CSS v4, Framer Motion, Lucide, QRCode, Supabase SSR/Admin, Zod, Vitest.
- **Database & RLS (`supabase/migrations/`)**:
  - `202612110001_initial_schema.sql`: All 15 tables (`businesses`, `business_users`, `business_locations`, `customers`, `loyalty_programs`, `card_templates`, `customer_cards`, `loyalty_transactions`, `rewards`, `redemptions`, `wallet_passes`, `subscriptions`, `attribution_events`, `audit_logs`, `background_jobs`) with UUID PKs, FKs, and indexes.
  - `202612110002_rls_and_rpcs.sql`: Row Level Security on all 15 tables + atomic PostgreSQL RPCs (`enroll_customer_with_card`, `issue_loyalty_transaction`, `redeem_customer_reward`).
- **Security & Domains (`src/lib/security/`, `src/domains/`)**:
  - HMAC-SHA256 signed QR tokens with `timingSafeEqual` verification.
  - Sliding-window rate limiter on public endpoints (`/api/landing`, `/api/auth/signup`, `/api/enroll`).
  - Server-side tenant membership verifier (`requireBusinessMembership`) on all business/staff routes.
  - Versioned `CardConfigV1` Zod schema (`schemaVersion: 1`), 12 business categories, stamps (4–12) & points.
  - Apple Wallet & Google Wallet integration modules gated on env credentials (never faked).
- **Flows & UI**:
  - Marketing landing (`/`), Multi-step signup with card builder & `sessionStorage` + UTM attribution (`/signup`), Login (`/login`), Auth callback (`/auth/callback`).
  - Public QR enrollment (`/enroll`) & mobile-responsive customer web card (`/c/[publicToken]`).
  - Staff counter (`/staff`) with QR/code verification, idempotent stamp issuance, and reward redemption.
  - Business dashboard (`/dashboard`) with metrics, recent activity, customer search, card builder, QR code, and staff invites.
  - Platform admin dashboard (`/admin`).
- **Verification**:
  - `npx tsc --noEmit`: passed.
  - `npx vitest run` (`tests/security-and-domains.test.ts`): 7/7 tests passed.
  - `npm run build`: production build succeeded (23/23 routes).
  - Live E2E HTTP acceptance test (`e2e_smoke.mjs`): Business A & B signup, QR PNG generation, cross-tenant 403 isolation, QR enrollment, customer web card QR, staff card verification, idempotent stamp issuance, reward unlock, and reward redemption all passed.

## Incomplete / Remaining Work
- Live smoke test against a hosted Supabase project (when `.env.local` is provided) and Vercel deployment.
- Optional P2: Apple Wallet `.pkpass` PKCS#7 signing & APNs push worker, Google Wallet JWT signing, and Supabase Storage logo upload UI.

## Exact Blocker
- None for local execution (`npm run dev` works out of the box using Node's built-in `node:sqlite` `.data/loyalty.db` and signed session cookies). Hosted Supabase `.env.local` and Vercel token are only needed for cloud deployment.
