# Workflow: Deployment
1. DevOps (`13`) prepares `.env.example`, CI/CD, DNS/SSL checklist, and rollback plan.
2. Human founder approves production resource creation, DNS, and deployment.
3. Post-deploy smoke check verifies `/api/health`, auth, and core user flow.
