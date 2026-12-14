# Workflow: Security Audit
1. AppSec (`11`) runs OWASP Top 10 review, secret scan, dependency audit, RLS & RBAC tests.
2. Security Auditor (`R3`) independently challenges findings and checks backups/incident plan.
3. Any Critical/High issue blocks deployment until remediated and re-verified.
