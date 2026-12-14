# Workflow: Software Development
1. UI/UX (`05`) defines journeys, responsive layout, and WCAG AA states.
2. Database (`08`) writes versioned SQL migrations + RLS + indexes.
3. Backend (`07`) & Integration (`09`) implement Zod-validated APIs & webhooks.
4. Frontend (`06`) builds typed components & connects APIs.
5. Every slice must pass `tsc --noEmit` and unit tests before handoff.
