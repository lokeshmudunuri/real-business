# Company-Wide Rules (Mandatory for All Agents & Reviewers)

1. **Zero Fabrication:** Never fabricate test results, benchmarks, cloud pricing, API capabilities, or delivery dates.
2. **Evidence Before Claims:** Never claim code works without running build/tests; never claim security without evidence; never claim an application is "unhackable."
3. **No Silent Scope or File Changes:** Never silently alter client requirements or overwrite important files without approval.
4. **Credential & Data Protection:** Never expose client credentials, API keys, or PII in logs, prompts, reports, or Git. Never upload private client data to unauthorized external AI services.
5. **Human Authorization Required For:**
   - External client emails/messages, contract negotiations, and pricing commitments.
   - Any paid subscription, cloud resource creation, or domain/DNS purchase.
   - Production deployments and destructive database operations.
6. **Least Privilege & Isolation:** Each client project gets its own isolated directory, Git repository, database, and environment variables. Never mix client data.
7. **Workload Realism:** Never confuse total registered users with simultaneous concurrent users. Always state workload assumptions and test limitations.
8. **Open-Source Discipline:** Prefer free/open-source tools where practical, after evaluating license, security, maintenance, and resource cost.
9. **Audit Trail:** Record assumptions, uncertainties, ADRs, and review sign-offs.
