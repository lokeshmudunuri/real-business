# StampCraft

Digital loyalty cards for small businesses. Customers scan a QR code, join in
seconds, and keep a wallet-style card on their phone. Staff scan the customer's
card QR to add stamps or points and redeem rewards.

## Stack

- Next.js 16 (App Router, Turbopack), React 19, TypeScript
- Tailwind CSS 4
- Supabase (Postgres, Auth, Storage) for hosted deployments
- SQLite (via `node:sqlite`) for zero-config local development

## Quick start (local)

Requirements: Node.js 22.13+ (24 LTS recommended) and npm.

```bash
npm install
copy .env.example .env.local   # macOS/Linux: cp .env.example .env.local
```

For local development you can leave the Supabase values empty. Set at least:

```env
QR_TOKEN_SECRET=replace-with-a-random-32-byte-hex-string
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

Generate a secret:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Then run:

```bash
npm run dev
```

Open http://localhost:3000, create a business, and the dashboard will show the
enrollment QR and public business QR.

Local data lives in `.data/`:

- `.data/loyalty.db` - SQLite database
- `.data/qr/` - generated QR PNGs
- `.data/logos/` - uploaded business logos

Set `LOCAL_DATA_DIR` to store these on a different volume. This is only
supported for single-instance deployments; do not use the local SQLite path on
Vercel or any horizontally scaled host.

To run a production build locally (single instance only):

```bash
set ALLOW_LOCAL_SQLITE=true
set QR_TOKEN_SECRET=your-secret
npm run build
npm start
```

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Production build + type check |
| `npm start` | Serve the production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript without emitting |
| `npm run test` | Vitest unit tests |
| `npm run test:e2e` | Local end-to-end smoke test (server must be running) |
| `npm run test:load` | Local enrollment/concurrency load test |

## Hosted deployment (Supabase + Vercel)

1. Create a Supabase project and apply the SQL files in `supabase/migrations/`
   in filename order. The latest migration is required for QR asset storage,
   atomic QR regeneration, distributed rate limiting, and the concurrency-safe
   enrollment RPC.
2. Configure the environment variables from `.env.example` in Vercel.
   `NEXT_PUBLIC_APP_URL` must be the canonical public origin (no trailing
   slash) because it is embedded in printed QR codes.
3. Set the Supabase Auth Site URL and redirect URLs to
   `https://your-domain/auth/callback`.
4. Deploy, then smoke-test signup, QR download, enrollment, stamping,
   redemption, and hub QR regeneration.

See [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md) for the full checklist,
scale notes, and known gaps.

## QR flows

- **Business hub QR** (`/b/[publicCode]`) - printed at the counter. It resolves
  the active program and shows the enrollment option. Regenerating it revokes
  the previous public code (410).
- **Enrollment QR** (`/enroll?token=...`) - signed, non-expiring enrollment
  link. The PNG is generated once and stored in Supabase Storage
  (`business-qr` bucket) or `.data/qr` locally.
- **Customer card QR** - HMAC-signed short-lived scan payload used by staff.
  Staff can also verify the printed card code.

## API overview

Public:

- `GET /api/b/[publicCode]` - business hub data
- `POST /api/enroll` - create/find a customer card
- `GET /api/c/[publicToken]` - customer card + scan token
- `GET /api/unsubscribe?token=...` - marketing unsubscribe

Authenticated business users:

- `GET /api/me/businesses`
- `GET /api/businesses/[id]/dashboard`
- `GET/POST /api/businesses/[id]/qr-hub`
- `GET /api/businesses/[id]/enrollment-qr`
- `GET /api/businesses/[id]/qr-image?file=...` (local storage only)
- `PATCH /api/businesses/[id]/profile`
- `POST /api/businesses/[id]/logo`
- `POST /api/businesses/[id]/staff`
- `PUT /api/cards/template`
- `POST /api/staff/verify-card`
- `POST /api/staff/transactions`
- `POST /api/staff/redeem`

Platform admin:

- `GET /api/admin/overview` (requires `ADMIN_EMAILS` in hosted mode)

## Security notes

- `QR_TOKEN_SECRET` signs enrollment and staff-scan tokens. Rotating it
  invalidates every existing QR code.
- Hosted mode refuses to fall back to local SQLite in production unless
  `ALLOW_LOCAL_SQLITE=true` is explicitly set.
- Rate limits use an atomic Postgres function in hosted mode and an in-process
  fallback locally.
- The `business-qr` storage bucket is public by design: QR images contain only
  the public hub code or an enrollment token that is already printed on the
  poster.
