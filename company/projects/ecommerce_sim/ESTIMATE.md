# Project Effort & Cost Estimate — Simulated E-Commerce Platform (`ecommerce_sim`)

**Prepared By:** Agent 03 — Estimation & Proposal Agent  
**Target Scale:** Up to **20 Lakh (2,000,000) Registered Users** (with Launch, Growth, and Scale tiers)  
**Currency & Tax Basis:** Indian Rupees (INR, ₹); **18% GST** explicitly separated and included; FX baseline `1 USD = ₹92.17` (mid-market reference; see FX/card markup notes).  
**Status:** Draft for Financial Reality Checker (`R2`), Devil's Advocate (`R5`), and Human Founder Approval *(per `company/COMPANY_RULES.md`, no external pricing commitments or cloud provisioning may occur without founder sign-off).*

---

## 1. Executive Summary & Workload Assumptions

Per **Company Rule #7 (Workload Realism)**, **20 lakh registered users ≠ 20 lakh simultaneous concurrent users**. Infrastructure sizing and third-party unit costs are modeled across three realistic operational stages:

| Metric / Assumption | Stage 1: Launch | Stage 2: Growth | Stage 3: Scale |
| :--- | :--- | :--- | :--- |
| **Registered Users** | **10,000** | **2,00,000 (2 Lakh)** | **20,00,000 (20 Lakh)** |
| **Monthly Active Users (MAU)** | ~3,500 (35%) | ~70,000 (35%) | ~6,00,000 steady (30%); **up to 20,00,000** during festive sales |
| **Peak Concurrent Users** | 15 – 30 | 200 – 400 | 2,000 – 5,000 (higher in flash sales) |
| **Monthly Orders** | ~1,000 | ~20,000 | ~1,50,000 |
| **Assumed Avg. Order Value (AOV)** | ₹1,200 | ₹1,200 | ₹1,200 |
| **Estimated Monthly GMV** | ₹12,00,000 (₹12L) | ₹2,40,00,000 (₹2.4 Cr) | ₹18,00,00,000 (₹18 Cr) |
| **Catalogue Size (SKUs)** | 1,000 – 3,000 | 10,000 – 25,000 | 50,000 – 1,00,000 |
| **Media Storage / CDN Bandwidth** | 15 GB / 100 GB/mo | 80 GB / 1.5 TB/mo | 400 GB / 12 TB/mo |

### Key Financial Takeaways
1. **One-Time Engineering Build (CAPEX):** **1,020 base hours** + **204 hours (20% risk buffer)** = **1,224 total estimated hours** (~14–18 weeks estimated calendar duration for a lean 3–4 person studio; *not a guaranteed delivery date*).
2. **Monthly Recurring Infrastructure OPEX (Lean Stack, incl. 18% GST, excl. Payment MDR):**
   - **Launch (10k users):** **~₹14,586 / month**
   - **Growth (2L users):** **~₹81,257 / month**
   - **Scale (20L users):** **~₹3,90,215 / month**
3. **Avoidable Cost Traps at 20 Lakh Users:** Choosing **Supabase Auth** or **Clerk** instead of **Custom Auth**, serving product images via **unoptimized Vercel/AWS CloudFront pay-as-you-go bandwidth** instead of **Cloudflare R2 ($0 egress)**, or firing **unthrottled Marketing WhatsApp / SMS** can inflate monthly bills by **₹3 Lakh to ₹25+ Lakh/month** unnecessarily.

---

## 2. One-Time Engineering Effort & Build Cost (CAPEX)

### 2.1 Effort Breakdown by Module & Discipline (Lean Studio)

Assumed lean studio composition: 1 Tech Lead / Architect (part-time/shared), 2 Full-Stack/Backend Engineers, 1 Frontend / UI-UX Engineer, and 1 QA / DevOps Engineer (~70–85 combined effective build hours/week across parallel tracks).

| Phase / Module | Scope Included | Primary Roles | Estimated Effort (Hours) |
| :--- | :--- | :--- | :---: |
| **1. Discovery & SRS** | Requirements workshop, edge-case specs, GST/refund policy rules, scope lock | Analyst / Tech Lead | 32 |
| **2. Architecture & DB Design** | System ADRs, Postgres schema, inventory locking model, order state machine | Architect / DB Eng | 48 |
| **3. UI/UX Design** | Design tokens, responsive storefront, search/PLP/PDP, checkout, admin wireframes | UI/UX Designer | 80 |
| **4. Auth & Accounts** | **Custom JWT/session auth (Postgres + Redis)**, phone/email OTP, OAuth, RBAC, addresses, wishlist | Backend / Frontend | 64 |
| **5. Product Catalogue & Media** | Categories, SKU variants, GST slabs, bulk pricing, R2 presigned uploads, WebP pipeline | Backend / Frontend | 80 |
| **6. Search & Discovery** | Typesense/Meilisearch indexing workers, faceted filters, typo-tolerance, autocomplete | Backend / Frontend | 56 |
| **7. Cart & Promotions** | Guest-to-auth cart merge, coupon/discount engine, shipping & GST calculation | Backend / Frontend | 56 |
| **8. Checkout & Payment Gateway** | Address validation, idempotent order creation, Razorpay Orders, webhook signature verification, refunds | Backend / Integration | 72 |
| **9. Inventory Management** | Atomic checkout stock reservation (TTL locks), oversell prevention, stock adjustments, alerts | Backend / DB Eng | 56 |
| **10. Orders & Fulfilment** | Order lifecycle state machine, GST invoice PDFs, cancellations, return/refund workflows | Backend / Frontend | 72 |
| **11. Admin Operations Portal** | Catalogue CRUD, CSV import, order management, inventory ops, promo rules, RBAC audit log | Frontend / Backend | 96 |
| **12. Notifications Pipeline** | Async queue workers, DLT SMS, WhatsApp utility templates, SES emails, retry/DLQ | Backend / Integration | 56 |
| **13. Customer Support Module** | Order-linked ticket submission, status tracking, admin triage queue, FAQ pages | Frontend / Backend | 40 |
| **14. Monitoring & Backups** | Sentry, Better Stack uptime/logs, OTel traces, automated DB backups/PITR + restore drill | DevOps / SRE | 36 + 24 = 60 |
| **15. QA, Load & Security Testing** | Unit/integration tests, Playwright E2E checkout, k6 concurrency/flash-sale test, security hardening | QA / Security / DevOps | 96 |
| **16. DevOps & CI/CD** | GitHub Actions, staging/prod isolation, Cloudflare WAF/rate-limiting, deployment runbooks | DevOps | 56 |
| **Base Engineering Total** | | | **1,020 hrs** |
| **Risk & Contingency Buffer (20%)** | Mandatory buffer for third-party API/DLT/Razorpay KYC delays, scope clarifications, bug triage | All | **204 hrs** |
| **Total Estimated Effort** | **Estimated Calendar Window: ~14–18 weeks** *(non-guaranteed; depends on client sign-off speed)* | | **1,224 hrs** |

> **Architectural Build Trade-off Note (Custom Auth vs. SaaS Auth):**  
> Building custom authentication (Postgres + Redis sessions + OTP verification) adds roughly **24–32 engineering hours** upfront (~₹60,000–₹80,000 one-time) compared to drop-in Clerk or Supabase Auth SDKs, but eliminates **₹1.77L–₹6.72L+/month** in per-MAU recurring fees at 20 lakh users.

### 2.2 Illustrative One-Time Build Pricing (INR) — Pending Founder Approval

*Note: Studio hourly rates below are commercial planning assumptions requiring Human Founder authorization before quoting to a client.*

| Studio Rate Scenario (Blended) | Base Effort (1,020 hrs) | With 20% Buffer (1,224 hrs) | 18% GST | Total Client Build Quote (Incl. GST) |
| :--- | :---: | :---: | :---: | :---: |
| **Lean Studio Rate (₹2,000/hr)** | ₹20,40,000 | ₹24,48,000 | ₹4,40,640 | **₹28,88,640** |
| **Standard Studio Rate (₹2,500/hr)** | ₹25,50,000 | ₹30,60,000 | ₹5,50,800 | **₹36,10,800** |
| **Senior-Heavy Rate (₹3,000/hr)** | ₹30,60,000 | ₹36,72,000 | ₹6,60,960 | **₹43,32,960** |

*Excluded from Build CAPEX:* Domain registration (~₹1,000–₹1,500/yr), TRAI DLT entity & template registration (~₹5,900 incl. GST), Razorpay KYC/legal compliance, third-party ERP/WMS/courier integrations (e.g., Shiprocket/Delhivery if added later), and ongoing monthly maintenance retainer (AMC, typically quoted separately at 25–40 hrs/month).

---

## 3. Monthly Recurring Infrastructure & 3rd-Party Costs (OPEX)

### 3.1 FX, Tax & Pricing Verification Rules
- **FX Reference:** `1 USD = ₹92.17 INR` (mid-market rate verified via [XE](https://www.xe.com/currencyconverter/convert/?Amount=1&From=USD&To=INR)). *Budget an additional **~2.5%–3.5%** if paying USD SaaS invoices via Indian corporate credit/debit cards.*
- **GST Treatment (18%):** Indian vendors (MSG91, Razorpay, Meta India INR billing) charge **18% GST** directly on invoices. Overseas USD SaaS/cloud vendors either charge 18% IGST on Indian billing accounts or attract **18% GST under Reverse Charge Mechanism (RCM)** for registered Indian businesses. All totals below show **Excl. GST** and **Incl. 18% GST**.

### 3.2 Verified Vendor Unit Rates & Sources

| Component | Recommended Vendor / Stack | Verified List Pricing Basis | Source |
| :--- | :--- | :--- | :--- |
| **Hosting / Compute** | Railway Pro / AWS ECS Fargate (`ap-south-1` Mumbai) | Railway Pro $20/mo base credit + ~$20/vCPU-mo, $10/GB RAM-mo, $0.05/GB egress | [Railway Pricing](https://railway.com/pricing) |
| **Managed Postgres** | Supabase Pro (Launch/Growth) → Dedicated Mumbai RDS / HA Postgres (Scale) | Supabase Pro $25/mo (incl. 100k MAU, 8 GB disk, Micro compute); Medium $60, Large $110, 2XL $410; Disk $0.125/GB; AWS RDS `db.t3.micro` ~$0.043–$0.045/hr in Mumbai | [Supabase Pricing](https://supabase.com/pricing) / [AWS RDS Pricing](https://aws.amazon.com/rds/postgresql/pricing/) |
| **Auth (Comparison)** | **Custom Auth (Recommended)** vs. Supabase Auth vs. Clerk | **Custom:** $0/MAU. **Supabase Auth:** 100k MAU incl., then **$0.00325/MAU**. **Clerk:** 50k MRU incl., then **$0.02/MRU** (~$0.018 volume). **Cognito Essentials:** 10k MAU free, then **$0.015/MAU** | [Supabase Docs](https://supabase.com/docs/guides/platform/billing-faq) / [Clerk Pricing](https://clerk.com/pricing) / [AWS Cognito Pricing](https://aws.amazon.com/cognito/pricing/) |
| **Storage & CDN** | **Cloudflare R2** + Cloudflare Pro/CDN *(vs. Vercel/CloudFront)* | **R2:** $0.015/GB-mo (10 GB free), Class B $0.36/1M reads, **$0.00 Egress**. *(Contrast: Vercel Fast Data Transfer $0.15/GB over 1 TB; CloudFront India ~$0.109/GB over 1 TB)* | [Cloudflare R2 Pricing](https://developers.cloudflare.com/r2/pricing/) / [Vercel Pricing](https://vercel.com/pricing) / [AWS CloudFront Pricing](https://aws.amazon.com/cloudfront/pricing/) |
| **Search Engine** | Typesense Cloud or Meilisearch Cloud | Typesense starts ~$21.60/mo (0.5 GB RAM); 2 GB RAM ~$0.18/hr (~$130/mo); 3-node HA ~3× single node. Meilisearch starts $20/mo | [Typesense Cloud](https://cloud.typesense.org/pricing) / [Meilisearch Pricing](https://www.meilisearch.com/pricing) |
| **Email** | Amazon SES (Essentials) *(vs. Resend)* | SES Essentials **$0.16 / 1,000 emails** (à la carte $0.10/1k). *(Resend Pro $20/mo for 50k, $35/mo for 100k)* | [AWS SES Pricing](https://aws.amazon.com/ses/pricing/) / [Resend Pricing](https://resend.com/pricing) |
| **Transactional SMS** | MSG91 (India DLT) | ~₹0.25/SMS at low volume slabs scaling down to **~₹0.16/SMS** at ~9.6L+ volume (+ 18% GST) | [MSG91 / India SMS Rates](https://msg91.com/in/pricing) |
| **WhatsApp Business API** | Meta India Direct + BSP | Meta India: **₹0.115/delivered** (Utility & Auth), **₹0.8631/delivered** (Marketing), Service first 1,000/mo free then ₹0.115 + BSP fee (+ 18% GST) | [Meta WhatsApp Platform Pricing](https://developers.facebook.com/docs/whatsapp/pricing) |
| **Payment Gateway** | Razorpay Standard India | **2.00%** domestic fee + **18% GST on fee** = **2.36% effective** (Setup ₹0, AMC ₹0; custom enterprise pricing negotiable >₹5L/mo) | [Razorpay Pricing](https://razorpay.com/pricing/) |
| **Monitoring & Backups** | Sentry + Better Stack + Postgres PITR | Sentry Team $29/mo, Business $89/mo (50k errors, 5M spans); Better Stack Basic ~$24–$30/mo, Small Biz ~$80/mo; Supabase PITR 7-day $100/mo, 14-day $200/mo | [Sentry Pricing](https://sentry.io/pricing/) / [Better Stack Pricing](https://betterstack.com/pricing) / [Supabase PITR](https://supabase.com/docs/guides/platform/backups) |

---

### 3.3 Monthly Recurring Cost Table (Recommended Lean Stack — INR)

*(Assumes Custom Auth, Cloudflare R2 zero-egress storage, AWS SES, OTP-scoped SMS, and Utility-only WhatsApp transactional alerts.)*

| Cost Category | Launch (10k Users) | Growth (2 Lakh Users) | Scale (20 Lakh Users) |
| :--- | :---: | :---: | :---: |
| **1. Hosting (Web, API, Workers, Redis)** | ₹3,687 *($40)* | ₹11,060 *($120)* | ₹50,694 *($550)* |
| **2. Managed Postgres (Primary + HA/Replica at Scale)** | ₹2,765 *($30)* | ₹10,600 *($115)* | ₹82,953 *($900)* |
| **3. Authentication (Custom Postgres + Redis)** | **₹0** | **₹0** | **₹0** |
| **4. Storage & CDN (Cloudflare R2 + CF Pro/Images)** | ₹461 *($5)* | ₹3,226 *($35)* | ₹11,982 *($130)* |
| **5. Search (Typesense / Meilisearch Cloud)** | ₹2,028 *($22)* | ₹11,982 *($130)* | ₹41,477 *($450, 3-node HA)* |
| **6. Transactional Email (AWS SES)** | ₹200 *(5k msgs)* | ₹1,200 *(80k msgs)* | ₹9,000 *(6L msgs)* |
| **7. Transactional SMS (MSG91 — OTP Fallback Only)** | ₹625 *(2.5k @ ₹0.25)* | ₹9,000 *(45k @ ₹0.20)* | ₹48,000 *(3L @ ₹0.16)* |
| **8. WhatsApp Utility Alerts (Meta ₹0.115 + BSP)** | ₹1,673 *(1.5k + BSP)* | ₹7,600 *(40k + BSP)* | ₹40,500 *(3L + BSP)* |
| **9. Monitoring, Logs & DB Backups/PITR** | ₹922 *($10)* | ₹14,194 *($154)* | ₹46,085 *($500)* |
| **Monthly Infra & SaaS Subtotal (Excl. GST)** | **₹12,361** | **₹68,862** | **₹3,30,691** |
| **GST @ 18%** | **₹2,225** | **₹12,395** | **₹59,524** |
| **TOTAL FIXED/SEMI-FIXED OPEX (Incl. 18% GST)** | **₹14,586 / mo** | **₹81,257 / mo** | **₹3,90,215 / mo** |
| **Annualized Infra & SaaS OPEX (Incl. 18% GST)** | **~₹1.75 Lakh / yr** | **~₹9.75 Lakh / yr** | **~₹46.83 Lakh / yr** |

#### Variable GMV-Linked Payment Gateway Cost (Razorpay @ 2% + 18% GST = 2.36% Effective)
*Deducted automatically per successful transaction from GMV settlements (not a fixed server bill):*

| Stage | Assumed Monthly Orders | Assumed Monthly GMV | Razorpay Fee (2.00%) | 18% GST on Fee | Total PG Deduction (2.36%) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Launch (10k)** | 1,000 | ₹12,00,000 | ₹24,000 | ₹4,320 | **₹28,320 / mo** |
| **Growth (2L)** | 20,000 | ₹2,40,00,000 | ₹4,80,000 | ₹86,400 | **₹5,66,400 / mo** |
| **Scale (20L)** | 1,50,000 | ₹18,00,00,000 | ₹36,00,000 | ₹6,48,000 | **₹42,48,000 / mo** |

*(Optimization: At Growth/Scale GMV, negotiate enterprise Razorpay rates—especially lower MDR on UPI—to potentially save 0.5%–1.2% of GMV, i.e., ₹9L–₹21L/month at ₹18 Cr GMV.)*

---

## 4. What Gets Expensive at 20 Lakh Users (Scaling Cost Triggers)

The following five line items create **non-linear bill shock** if not architected correctly before Launch:

### 1. Auth MAU Pricing Trap (Supabase Auth vs. Clerk vs. Custom Auth)
Because e-commerce users return periodically, **MAUs scale sharply during sales**. Look at the monthly Auth bill alone at 20 lakh registered users:

| Auth Provider | Pricing Rule | At 6 Lakh Steady MAU (Incl. 18% GST) | At 20 Lakh Festive MAU (Incl. 18% GST) | Verdict |
| :--- | :--- | :---: | :---: | :--- |
| **Custom Auth (Postgres + Redis)** | $0/MAU (storage/Redis only) | **₹0 / mo** *(extra)* | **₹0 / mo** *(extra)* | **Recommended** |
| **Supabase Auth** | 100k MAU free, then **$0.00325/MAU** | **₹1,76,736 / mo** *($1,625 overage)* | **₹6,71,597 / mo** *($6,175 overage)* | **Expensive >100k MAU** |
| **Clerk (List Pro)** | 50k MRU free, then **~$0.018–$0.02/MRU** | **~₹10.8L–₹12.0L / mo** *(needs Enterprise quote)* | **>₹38L / mo list** *(Enterprise only)* | **Prohibitive without custom contract** |
| **AWS Cognito Essentials** | 10k MAU free, then **$0.015/MAU** | **₹9,62,531 / mo** *($8,850)* | **₹32,46,688 / mo** *($29,850)* | **Prohibitive on Essentials** |

### 2. Transactional SMS & Marketing WhatsApp Messaging
- **SMS Volume Creep:** At ₹0.16–₹0.25/SMS + 18% GST, restricting SMS to **login OTP fallback** keeps Scale SMS at ~**₹56,640/mo**. If the app sends SMS for every order placed, packed, shipped, and delivered (4–5 SMS/order × 1.5L orders = 7.5L SMS), SMS jumps to **₹1.4L–₹1.8L/mo**. Using in-app push notifications + email + single WhatsApp utility alerts prevents this.
- **WhatsApp Marketing Broadcasts (The #1 Hidden Bill):** Meta's **Marketing** template rate in India is **₹0.8631/delivered message** (**7.5× more expensive** than Utility/Auth at ₹0.115). Sending just **2 promotional WhatsApp broadcasts per month** to half the user base (10L users × 2 = 20L messages) costs **₹17,26,200/mo** excl. GST (**₹20,36,916/mo incl. 18% GST**) — **5× the entire server/database bill!**

### 3. Image & Asset Bandwidth (Egress Trap)
E-commerce pages are image-heavy (15–30 thumbnails per search/PLP scroll). At 20 lakh users, **10–15 TB/month** of image/asset bandwidth is normal:
- **Cloudflare R2 + CDN:** **$0/GB egress** (~₹14,139/mo incl. GST for 400 GB storage + 200M reads + CF Pro).
- **Vercel Pro Fast Data Transfer ($0.15/GB over 1 TB):** 12 TB costs **$1,650/mo = ₹1,79,455/mo incl. GST** (plus Next.js Image Optimization charges if uncached).
- **AWS CloudFront India Pay-As-You-Go (~$0.109/GB over 1 TB):** 12 TB costs **~$1,200/mo = ₹1,30,513/mo incl. GST** *(unless moved to CloudFront Flat-Rate Business $200/mo, which caps at 125M requests/mo).*

### 4. High-Availability Database, PITR & Read Replicas
At 20 lakh users and 1.5L orders/month, a single shared-CPU Postgres instance will lock up during flash sales due to inventory row contention, cart writes, and admin reporting queries. Moving to Multi-AZ dedicated compute + Read Replica + 14-day PITR + high IOPS shifts DB + backup cost from **₹3,263/mo** (Launch) to **~₹1.2L+/mo** (Scale).

### 5. Payment Gateway MDR on High GMV
At **₹18 Cr/month GMV**, Razorpay's standard **2.36% effective deduction** equals **₹42.48 Lakh/month**. Negotiating lower UPI/card enterprise MDR with Razorpay or PayU/Cashfree directly impacts unit economics far more than optimizing server costs.

---

## 5. Renewal, Lock-In & Budget Governance Warnings

1. **Annual Renewal / Free-Tier Cliffs:** Free tiers on Sentry, Better Stack, Resend, Clerk, and Cloudflare vanish suddenly once traffic crosses daily/monthly caps. Enable **hard spend alerts** at 50%, 80%, and 100% of monthly budgets.
2. **No Silent Vendor Lock-In:** Keep Auth (Postgres + Redis), Media (S3-compatible R2), and Search (open-source Typesense/Meilisearch) portable so the studio can self-host or switch Indian cloud regions (`ap-south-1`) if USD/INR FX spikes or vendor pricing changes.
3. **Contingency Reminder:** Operational cloud budgets at Growth and Scale should retain a **20%–25% monthly spike reserve** for festive sales (Diwali/EOSS) when concurrent traffic, SMS OTPs, and Sentry error/span volumes surge 3×–5× over baseline.
