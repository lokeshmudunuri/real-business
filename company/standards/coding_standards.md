# Coding Standards

- **TypeScript:** `strict: true`; zero `any` in domain/API boundaries without explicit justification.
- **Validation:** Validate all external inputs (HTTP bodies, query params, webhooks, env vars) with Zod.
- **Modularity:** Separate domain logic (`src/domains/*`), infrastructure/DB (`src/lib/*`), and UI (`src/components/*`, `src/app/*`).
- **Error Handling:** Return safe, user-readable errors to clients; log structured JSON events (`ts`, `level`, `event`, metadata) server-side without PII or secrets.
- **Dependencies:** Avoid bloat; justify every new package by license, maintenance, and bundle/runtime impact.
