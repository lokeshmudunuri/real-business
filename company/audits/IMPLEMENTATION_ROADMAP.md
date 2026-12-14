# Implementation Roadmap

## Phase A — Immediate (This Week, ₹0–₹850)
1. Apply `supabase/migrations/202612130001_qr_storage_and_scaling.sql` in Supabase SQL Editor.
2. Push `main` (`662c44f`+) to private GitHub repo `lokeshmudunuri/real-business`.
3. Add GitHub Actions CI workflow (`.github/workflows/ci.yml`: `tsc --noEmit`, `vitest run`, `npm run build`).
4. Deploy StampCraft to Vercel with Resend Custom SMTP for reliable signup & password-recovery emails.

## Phase B — Commercial Readiness (Before Charging Clients)
1. Upgrade Supabase to Pro ($25/mo) for daily backups/PITR and no auto-pause; upgrade Vercel to Pro ($20/mo) for commercial compliance.
2. Run a backup/restore drill and document the recovery runbook.
3. Have legal counsel review `/privacy`, `/terms`, `/cookies` and set `NEXT_PUBLIC_CONTACT_EMAIL`.

## Phase C — AI Studio Operations Growth
1. Add persistent subagent definitions/prompts into `.agents/` or a lightweight CLI runner if needed across sessions.
2. Connect CodeRabbit (if client-approved) and Gitleaks to GitHub PRs.
3. Only add human contractors (part-time UI/UX, legal reviewer, senior security reviewer) when client revenue funds them.
