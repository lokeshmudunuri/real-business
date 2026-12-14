# Company Security Audit

## Verified Controls (StampCraft)
- Server-side `requireBusinessMembership` + PostgreSQL RLS on all tenant tables.
- HMAC-SHA256 signed QR tokens with `timingSafeEqual`; `Cache-Control: no-store` on sensitive endpoints.
- Secret scan on `src/app/**/*.tsx` and `src/components/**/*.tsx`: **0** server secrets (`SUPABASE_SERVICE_ROLE_KEY`, `QR_TOKEN_SECRET`, `sb_secret_`) found in client code.
- `.gitignore` excludes `.env*` (except `.env.example`) and `.data/`.

## Open Gaps Requiring Action
1. **Unapplied DB Migration (`202612130001`):** Distributed `check_rate_limit` RPC and `qr_assets` are not yet live on Supabase.
2. **No Automated Backups on Free Tier:** Supabase Free has no daily backups/PITR; upgrade to Pro before onboarding paying customers.
3. **External AI Privacy Gate:** Sending private client code to CodeRabbit or external LLMs requires explicit client authorization in `COMPANY_RULES.md`.
4. **No Automated Secret/SAST CI Gate Yet:** Add `gitleaks` + `npm audit` in GitHub Actions before scaling team/clients.
