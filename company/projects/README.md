# Client Projects Workspace

Each client engagement receives an isolated project directory (and in real engagements, its own separate Git repository, Supabase/Postgres project, and hosting account).

## Isolation Rules
- Never copy one client's source code, `.env`, database dumps, or proprietary assets into another client's workspace.
- Only generic templates from `company/templates/` and standards from `company/standards/` may be reused across projects.

## Current Workspaces
- `ecommerce_sim/` — Stage 8 simulated client project (20 lakh registered users e-commerce platform) used to test the 15-agent workforce and 5-member independent review council.
