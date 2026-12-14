# Workflow: Maintenance & Support
1. Maintenance Agent (`15`) monitors `/api/health`, SSL/domain expiry, failed jobs, and backups.
2. Logs incidents with root cause & remediation.
3. Production DB/code hotfixes require human authorization and QA/Security sign-off.
