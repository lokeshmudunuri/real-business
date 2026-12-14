# Security Standards

- **Standards Baseline:** OWASP Top 10, OWASP ASVS Level 1 (Level 2 for payments/PII).
- **Authentication & Sessions:** Proven providers (Supabase Auth / OAuth2 / OIDC), `HttpOnly`, `Secure`, `SameSite=Lax` cookies; never roll custom password hashing in production unless audited.
- **Authorization & Multi-Tenancy:** Server-side membership/role checks on every route + PostgreSQL Row Level Security (RLS) on all tenant tables. Never trust client-supplied `tenantId` or `userId`.
- **Input & Output Validation:** Strict Zod schemas on all API inputs; parameterized SQL/RPCs; `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, HSTS.
- **Secrets:** Never commit `.env*`, service-role keys, or private keys. Separate `dev`, `staging`, and `prod` credentials.
- **File Uploads:** Validate MIME type, max size, and file magic bytes; store in private buckets or scoped paths.
- **Idempotency & Rate Limiting:** Require idempotency keys on all state-changing financial/loyalty mutations; rate-limit public endpoints.
- **AI Endpoints:** Server-side only, authenticated, rate-limited, input-bounded, never exposing system prompts or admin tools.
