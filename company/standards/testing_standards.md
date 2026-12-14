# Testing Standards

- **Gate 1 (Static):** `npx tsc --noEmit` and `npm run lint` must pass with 0 errors.
- **Gate 2 (Unit & Security):** `Vitest` / `pytest` tests covering schemas, token signing/tamper rejection, idempotency, and authorization guards.
- **Gate 3 (Integration & E2E):** Real HTTP / Playwright tests against a running build (`next start`) verifying happy paths, cross-tenant `403` denials, unauthenticated `401` denials, and persistence across restarts.
- **Gate 4 (Production Build):** `npm run build` must succeed before any staging/production release.
- **Rule:** Never mark a test `PASS` unless it was actually executed against the current code. Never mock away the security check being tested.
