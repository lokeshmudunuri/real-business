-- ============================================================================
-- Universal Digital Loyalty SaaS - Initial Schema (15 Required Tables)
-- ============================================================================

create extension if not exists "pgcrypto";

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. businesses
create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  category text not null,
  timezone text not null default 'UTC',
  whatsapp text,
  logo_url text,
  enrollment_secret text not null default encode(gen_random_bytes(24), 'hex'),
  status text not null default 'active' check (status in ('active', 'suspended', 'onboarding')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_businesses_slug on public.businesses (slug);
create index if not exists idx_businesses_status on public.businesses (status);

create trigger trg_businesses_updated_at
  before update on public.businesses
  for each row execute function public.set_updated_at();

-- 2. business_users
create table if not exists public.business_users (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'manager', 'staff')),
  display_name text not null,
  email text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, user_id)
);

create index if not exists idx_business_users_user_id on public.business_users (user_id);
create index if not exists idx_business_users_business_id on public.business_users (business_id);

create trigger trg_business_users_updated_at
  before update on public.business_users
  for each row execute function public.set_updated_at();

-- 3. business_locations
create table if not exists public.business_locations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  address text,
  latitude double precision,
  longitude double precision,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_business_locations_business_id on public.business_locations (business_id);

create trigger trg_business_locations_updated_at
  before update on public.business_locations
  for each row execute function public.set_updated_at();

-- 4. customers
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  full_name text not null,
  email text,
  phone text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_customers_business_email
  on public.customers (business_id, lower(email))
  where email is not null;

create unique index if not exists idx_customers_business_phone
  on public.customers (business_id, phone)
  where phone is not null;

create index if not exists idx_customers_business_id on public.customers (business_id);

create trigger trg_customers_updated_at
  before update on public.customers
  for each row execute function public.set_updated_at();

-- 5. loyalty_programs
create table if not exists public.loyalty_programs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  program_type text not null check (program_type in ('stamps', 'points')),
  stamps_required integer not null default 8 check (stamps_required between 4 and 12),
  points_per_visit integer not null default 10 check (points_per_visit >= 1),
  points_reward_threshold integer not null default 100 check (points_reward_threshold >= 10),
  reward_title text not null,
  reward_description text,
  welcome_stamp boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_loyalty_programs_business_id on public.loyalty_programs (business_id);

create trigger trg_loyalty_programs_updated_at
  before update on public.loyalty_programs
  for each row execute function public.set_updated_at();

-- 6. card_templates
create table if not exists public.card_templates (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  program_id uuid not null references public.loyalty_programs(id) on delete cascade,
  schema_version integer not null default 1,
  config jsonb not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_card_templates_business_id on public.card_templates (business_id);
create index if not exists idx_card_templates_program_id on public.card_templates (program_id);

create trigger trg_card_templates_updated_at
  before update on public.card_templates
  for each row execute function public.set_updated_at();

-- 7. customer_cards
create table if not exists public.customer_cards (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  program_id uuid not null references public.loyalty_programs(id) on delete cascade,
  card_code text not null unique,
  public_token text not null unique,
  stamp_balance integer not null default 0 check (stamp_balance >= 0),
  points_balance integer not null default 0 check (points_balance >= 0),
  lifetime_stamps integer not null default 0 check (lifetime_stamps >= 0),
  lifetime_points integer not null default 0 check (lifetime_points >= 0),
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, customer_id, program_id)
);

create index if not exists idx_customer_cards_business_id on public.customer_cards (business_id);
create index if not exists idx_customer_cards_customer_id on public.customer_cards (customer_id);
create index if not exists idx_customer_cards_public_token on public.customer_cards (public_token);
create index if not exists idx_customer_cards_card_code on public.customer_cards (card_code);

create trigger trg_customer_cards_updated_at
  before update on public.customer_cards
  for each row execute function public.set_updated_at();

-- 8. loyalty_transactions (immutable ledger)
create table if not exists public.loyalty_transactions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_card_id uuid not null references public.customer_cards(id) on delete cascade,
  staff_user_id uuid references auth.users(id) on delete set null,
  transaction_type text not null check (transaction_type in ('stamp_add', 'points_add', 'welcome_stamp', 'reward_redeem', 'adjustment')),
  stamps_delta integer not null default 0,
  points_delta integer not null default 0,
  idempotency_key text not null,
  note text,
  created_at timestamptz not null default now(),
  unique (business_id, idempotency_key)
);

create index if not exists idx_loyalty_transactions_business_created
  on public.loyalty_transactions (business_id, created_at desc);
create index if not exists idx_loyalty_transactions_card_created
  on public.loyalty_transactions (customer_card_id, created_at desc);

-- 9. rewards
create table if not exists public.rewards (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_card_id uuid not null references public.customer_cards(id) on delete cascade,
  program_id uuid not null references public.loyalty_programs(id) on delete cascade,
  title text not null,
  status text not null default 'unlocked' check (status in ('unlocked', 'redeemed', 'expired')),
  unlocked_at timestamptz not null default now(),
  redeemed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_rewards_business_status on public.rewards (business_id, status);
create index if not exists idx_rewards_card_status on public.rewards (customer_card_id, status);

create trigger trg_rewards_updated_at
  before update on public.rewards
  for each row execute function public.set_updated_at();

-- 10. redemptions
create table if not exists public.redemptions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  reward_id uuid not null unique references public.rewards(id) on delete cascade,
  customer_card_id uuid not null references public.customer_cards(id) on delete cascade,
  staff_user_id uuid not null references auth.users(id) on delete restrict,
  transaction_id uuid references public.loyalty_transactions(id) on delete set null,
  redeemed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_redemptions_business_id on public.redemptions (business_id, redeemed_at desc);

-- 11. wallet_passes
create table if not exists public.wallet_passes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_card_id uuid not null references public.customer_cards(id) on delete cascade,
  platform text not null check (platform in ('apple', 'google')),
  serial_number text not null,
  auth_token text not null,
  push_token text,
  status text not null default 'pending' check (status in ('pending', 'issued', 'updated', 'revoked')),
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (platform, serial_number)
);

create index if not exists idx_wallet_passes_business_id on public.wallet_passes (business_id);
create index if not exists idx_wallet_passes_card_id on public.wallet_passes (customer_card_id);

create trigger trg_wallet_passes_updated_at
  before update on public.wallet_passes
  for each row execute function public.set_updated_at();

-- 12. subscriptions
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null unique references public.businesses(id) on delete cascade,
  plan_code text not null default 'starter_free',
  status text not null default 'trialing' check (status in ('trialing', 'active', 'past_due', 'canceled')),
  free_stamps_limit integer not null default 100,
  currency text not null default 'USD',
  amount_cents integer not null default 0,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_subscriptions_updated_at
  before update on public.subscriptions
  for each row execute function public.set_updated_at();

-- 13. attribution_events
create table if not exists public.attribution_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses(id) on delete set null,
  attribution_key text not null unique,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_content text,
  referral_code text,
  referrer text,
  landed_at timestamptz not null default now(),
  converted_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_attribution_events_business_id on public.attribution_events (business_id);

-- 14. audit_logs
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  target_type text not null,
  target_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_business_created
  on public.audit_logs (business_id, created_at desc);

-- 15. background_jobs
create table if not exists public.background_jobs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses(id) on delete cascade,
  job_type text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued', 'running', 'completed', 'failed')),
  attempts integer not null default 0,
  last_error text,
  run_after timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_background_jobs_status_run_after
  on public.background_jobs (status, run_after);

create trigger trg_background_jobs_updated_at
  before update on public.background_jobs
  for each row execute function public.set_updated_at();
