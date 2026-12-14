# Company Operating Model

## 1. Purpose
Operate a lean, high-integrity software development studio powered by Antigravity subagents and a human founder/operator, prioritizing correctness, security, and realistic unit economics over hype.

## 2. Delivery Pipeline & Stage Gates

1. **Discovery & Requirements:** Business Development (`01`) qualifies lead -> Requirements Analyst (`02`) produces SRS, user stories, acceptance criteria, and open questions.
2. **Architecture & Estimation:** Chief Software Architect (`04`) produces ADRs and system/DB design -> Estimation Agent (`03`) calculates effort & cloud costs -> **Technical Reality Checker (`R1`)** and **Financial Reality Checker (`R2`)** challenge both before client proposal is sent.
3. **Human Approval Gate 1:** Human founder approves scope, price, and timeline before any contract or external commitment.
4. **UI/UX & Engineering:** UI/UX Designer (`05`) specifies journeys and components -> Frontend (`06`), Backend (`07`), Database (`08`), and Integration (`09`) Engineers implement in isolated project workspaces.
5. **Verification & Security Gate:** QA (`10`), AppSec (`11`), and Performance (`12`) Engineers independently test the build -> **Security Auditor (`R3`)**, **Quality Auditor (`R4`)**, and **Devil's Advocate (`R5`)** challenge all claims.
6. **Human Approval Gate 2:** Human founder approves production deployment, DNS changes, paid resources, and client handover.
7. **Handover & Operations:** Documentation Agent (`14`) prepares handover -> Maintenance Agent (`15`) monitors uptime, SSL, backups, and support tickets.

## 3. Issue Escalation & Conflict Resolution
- Any agent or reviewer discovering a defect logs an issue with **Severity (`P0`–`P3`)**, **Owner**, **Expected Resolution**, and **Re-verification Criteria**.
- **No agent may approve its own high-risk work.** Security, database migrations, and cost estimates require independent review.
- Unresolved `P0` or `P1` issues block release.

## 4. Honesty & Execution States
Every agent capability must be classified accurately:
- **Defined:** Role spec exists in `company/agents/`.
- **Configured:** Registered via Antigravity `define_subagent` or `run_workflow`.
- **Executable:** Can be invoked with `invoke_subagent` and real tools.
- **Tested:** Executed on a real or simulated task with verified output.
- **Autonomous:** Runs unattended on schedules/triggers (currently **limited** by human-in-the-loop gates and session scope).
