# Technology & Tool Audit

| Candidate Tool | Verdict | License / Cost | Resource / Privacy Impact | Decision & Reason |
| :--- | :--- | :--- | :--- | :--- |
| **Antigravity Subagents (`define_subagent` / `invoke_subagent`)** | **ADOPT** | Included | Zero extra RAM/cost | Native orchestration already works in-session without adding LangGraph/CrewAI/AutoGen. |
| **OpenHands / LangGraph / CrewAI / AutoGen** | **DEFER** | OSS (MIT/Apache) | High Python/Docker/API overhead | Unnecessary duplication while Antigravity handles subagent orchestration. |
| **Playwright MCP** | **ADOPT** | Apache 2.0 / Free | Low (headless Chromium) | Already installed & working for real browser checks. |
| **Vitest** | **ADOPT** | MIT / Free | Minimal | Already installed & passing (16/16 tests) for TS/Node. |
| **GitHub Actions + GitHub Issues** | **ADOPT** | Free (2,000 CI min/mo private) | Zero local RAM | Best free CI gate (`tsc`, `vitest`, `build`) & issue tracking. |
| **Gitleaks / `npm audit`** | **RECOMMEND (CI)** | MIT / Free | Minimal | Lightweight secret & dependency scanning in GitHub Actions. |
| **Semgrep / Trivy / OWASP ZAP** | **DEFER TO STAGING** | OSS / Free | Medium–High CPU/RAM | Add Semgrep/Trivy in GitHub Actions; run ZAP only against staging URLs with permission. |
| **Docker / Terraform / Prometheus / Grafana** | **DEFER** | OSS / Free | High ops complexity | Unnecessary on Vercel + Supabase modular monolith; revisit only if moving to VPS/K8s. |
| **CodeRabbit** | **CONDITIONAL** | Free (limited on private) / ~$24–30/mo | Sends PR diffs to CodeRabbit cloud | Use free PR summaries on private repos only if client authorizes external AI diff review. |
