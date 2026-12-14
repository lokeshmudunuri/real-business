# Architecture Standards

- **Default Stack:** Next.js App Router + TypeScript + Tailwind CSS + PostgreSQL (Supabase) + Vercel (or containerized Node when persistent workers are required).
- **Simplicity First:** Start as a modular monolith. Do not introduce microservices, Redis, Kafka, or Kubernetes until measured bottlenecks justify the operational cost.
- **Database Integrity:** UUID PKs, foreign keys, `timestamptz` timestamps, atomic RPCs/transactions for balance mutations, and explicit pagination (`limit`/`offset` or cursor) on all list endpoints.
- **Caching:** Immutable caching for fingerprinted static assets; `Cache-Control: no-store` for authenticated dashboards, user balances, and token verification endpoints.
- **ADRs:** Record every major stack or schema choice in an Architecture Decision Record with trade-offs and single points of failure.
