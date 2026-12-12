-- ============================================================================
-- StampCraft - Additive Grants, Business QR Codes, Reviews, & Messaging Schema
-- Safe to run on top of 202612110001, 202612110002, and 202612110003.
-- ============================================================================

-- 1. Fix PostgreSQL role privileges (resolves 42501 permission denied)
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all routines in schema public to service_role;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;

-- 2. Business public landing metadata (Google Reviews, Menu/Website, Contact)
alter table public.businesses
  add column if not exists google_reviews_url text,
  add column if not exists website_url text,
  add column if not exists menu_url text,
  add column if not exists contact_phone text,
  add column if not exists contact_email text,
  add column if not exists description text;

-- 3. Business QR Codes (non-guessable public_code, supports regeneration & revocation)
create table if not exists public.business_qr_codes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  public_code text not null unique,
  status text not null default 'active' check (status in ('active', 'revoked')),
  created_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_business_qr_codes_business_status
  on public.business_qr_codes (business_id, status);
create index if not exists idx_business_qr_codes_public_code
  on public.business_qr_codes (public_code);

alter table public.business_qr_codes enable row level security;

create policy "business_qr_codes_select_member"
  on public.business_qr_codes for select
  to authenticated
  using (public.is_business_member(business_id));

create policy "business_qr_codes_manage_admin"
  on public.business_qr_codes for all
  to authenticated
  using (public.is_business_admin(business_id))
  with check (public.is_business_admin(business_id));

-- 4. Customer consent & notification preferences
alter table public.customers
  add column if not exists marketing_consent boolean not null default false,
  add column if not exists consent_updated_at timestamptz,
  add column if not exists notification_preferences jsonb not null default '{"email": true, "sms": false, "whatsapp": false}'::jsonb,
  add column if not exists unsubscribe_token text unique default encode(gen_random_bytes(16), 'hex'),
  add column if not exists unsubscribed_at timestamptz;

-- 5. Notification delivery & deduplication ledger
create table if not exists public.notification_logs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  channel text not null check (channel in ('email', 'sms', 'whatsapp')),
  dedupe_key text not null,
  subject text,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'skipped_unsubscribed')),
  error_message text,
  created_at timestamptz not null default now(),
  unique (business_id, dedupe_key)
);

create index if not exists idx_notification_logs_business_created
  on public.notification_logs (business_id, created_at desc);

alter table public.notification_logs enable row level security;

create policy "notification_logs_select_member"
  on public.notification_logs for select
  to authenticated
  using (public.is_business_member(business_id));

-- Re-apply grants for newly created tables
grant all on public.business_qr_codes, public.notification_logs to service_role;
grant select, insert, update, delete on public.business_qr_codes, public.notification_logs to authenticated;
