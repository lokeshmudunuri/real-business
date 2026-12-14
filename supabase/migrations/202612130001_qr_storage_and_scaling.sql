-- ============================================================================
-- StampCraft - QR asset storage, distributed rate limiting, and concurrency
-- hardening for high-volume enrollment.
--
-- Safe to run on top of 202612120002. Everything is additive/idempotent.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Persisted QR assets (hub QR + enrollment QR)
--    Generated once, stored in Supabase Storage, served by stable public URL.
-- ----------------------------------------------------------------------------
create table if not exists public.qr_assets (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  kind text not null check (kind in ('hub', 'enrollment')),
  reference_id text not null,
  target_url text not null,
  public_url text not null,
  storage_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (kind, reference_id)
);

create index if not exists idx_qr_assets_business
  on public.qr_assets (business_id, kind);

alter table public.qr_assets enable row level security;

drop policy if exists "qr_assets_select_member" on public.qr_assets;
create policy "qr_assets_select_member"
  on public.qr_assets for select
  to authenticated
  using (public.is_business_member(business_id));

grant all on public.qr_assets to service_role;
grant select on public.qr_assets to authenticated;

-- Public bucket: QR images contain no secrets beyond the public hub code and
-- an HMAC-signed enrollment token, both of which the QR itself exposes.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'business-qr',
  'business-qr',
  true,
  524288,
  array['image/png']
)
on conflict (id) do update
set
  public = true,
  file_size_limit = 524288,
  allowed_mime_types = array['image/png'];

-- Storage objects are written by the service role only (server-generated), so
-- no authenticated insert/update policies are required.

-- ----------------------------------------------------------------------------
-- 2. One active public QR code per business
--    Concurrent GET / regenerate requests could previously create duplicates.
-- ----------------------------------------------------------------------------
with ranked as (
  select
    id,
    row_number() over (
      partition by business_id
      order by created_at desc, id desc
    ) as rn
  from public.business_qr_codes
  where status = 'active'
)
update public.business_qr_codes q
set status = 'revoked', revoked_at = now()
from ranked r
where q.id = r.id and r.rn > 1;

create unique index if not exists idx_business_qr_codes_one_active
  on public.business_qr_codes (business_id)
  where status = 'active';

-- ----------------------------------------------------------------------------
-- 3. Atomic QR regeneration (revoke old + insert new in one transaction)
-- ----------------------------------------------------------------------------
create or replace function public.regenerate_business_qr_code(
  p_business_id uuid,
  p_created_by uuid
)
returns table (id uuid, public_code text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_id uuid;
begin
  if p_created_by is not null and not exists (
    select 1 from public.business_users bu
    where bu.business_id = p_business_id
      and bu.user_id = p_created_by
      and bu.is_active = true
      and bu.role in ('owner', 'manager')
  ) then
    raise exception 'Unauthorized to regenerate QR code for business';
  end if;

  -- Serialize concurrent regenerations for the same business.
  perform pg_advisory_xact_lock(hashtext('business_qr:' || p_business_id::text));

  update public.business_qr_codes
  set status = 'revoked', revoked_at = now()
  where business_id = p_business_id and status = 'active';

  v_code := substr(replace(gen_random_uuid()::text, '-', ''), 1, 24);

  insert into public.business_qr_codes (business_id, public_code, status, created_by)
  values (p_business_id, v_code, 'active', p_created_by)
  returning business_qr_codes.id, business_qr_codes.public_code
  into v_id, v_code;

  return query select v_id, v_code;
end;
$$;

revoke all on function public.regenerate_business_qr_code(uuid, uuid) from public;
revoke all on function public.regenerate_business_qr_code(uuid, uuid) from anon, authenticated;
grant execute on function public.regenerate_business_qr_code(uuid, uuid) to service_role;

-- ----------------------------------------------------------------------------
-- 4. Distributed rate limiting (shared by every serverless instance)
-- ----------------------------------------------------------------------------
create table if not exists public.rate_limit_counters (
  key text primary key,
  window_started_at timestamptz not null default now(),
  count integer not null default 0
);

create index if not exists idx_rate_limit_counters_window
  on public.rate_limit_counters (window_started_at);

alter table public.rate_limit_counters enable row level security;

grant all on public.rate_limit_counters to service_role;

create or replace function public.check_rate_limit(
  p_key text,
  p_limit integer,
  p_window_seconds integer
)
returns table (allowed boolean, remaining integer, reset_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_limit < 1 or p_window_seconds < 1 then
    raise exception 'Invalid rate limit parameters';
  end if;

  return query
  insert into public.rate_limit_counters as rl (key, window_started_at, count)
  values (p_key, now(), 1)
  on conflict (key) do update
  set
    window_started_at = case
      when rl.window_started_at <= now() - make_interval(secs => p_window_seconds)
      then now()
      else rl.window_started_at
    end,
    count = case
      when rl.window_started_at <= now() - make_interval(secs => p_window_seconds)
      then 1
      else rl.count + 1
    end
  returning
    rl.count <= p_limit,
    greatest(p_limit - rl.count, 0),
    rl.window_started_at + make_interval(secs => p_window_seconds);
end;
$$;

revoke all on function public.check_rate_limit(text, integer, integer) from public;
revoke all on function public.check_rate_limit(text, integer, integer) from anon, authenticated;
grant execute on function public.check_rate_limit(text, integer, integer) to service_role;

-- Opportunistic cleanup so the counter table does not grow forever. The
-- function is safe to call from a cron job / scheduled function.
create or replace function public.prune_rate_limit_counters(p_older_than_seconds integer default 86400)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer;
begin
  delete from public.rate_limit_counters
  where window_started_at < now() - make_interval(secs => greatest(p_older_than_seconds, 60));
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.prune_rate_limit_counters(integer) from public;
revoke all on function public.prune_rate_limit_counters(integer) from anon, authenticated;
grant execute on function public.prune_rate_limit_counters(integer) to service_role;

-- ----------------------------------------------------------------------------
-- 5. Enrollment hardening
--    * serialize same-customer enrollments to avoid duplicate-key races
--    * recover from a concurrent customer insert with a re-select
--    * reject suspended businesses
-- ----------------------------------------------------------------------------
create or replace function public.enroll_customer_with_card(
  p_business_id uuid,
  p_program_id uuid,
  p_full_name text,
  p_email text,
  p_phone text,
  p_card_code text,
  p_public_token text
)
returns table (
  customer_id uuid,
  customer_card_id uuid,
  card_code text,
  public_token text,
  stamp_balance integer,
  points_balance integer,
  is_new_card boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer_id uuid;
  v_card_id uuid;
  v_card_code text;
  v_public_token text;
  v_stamp_balance integer := 0;
  v_points_balance integer := 0;
  v_welcome_stamp boolean := false;
  v_program_type text;
  v_points_per_visit integer := 10;
  v_is_new boolean := false;
  v_email text;
  v_phone text;
  v_lock_key text;
begin
  select lp.welcome_stamp, lp.program_type, lp.points_per_visit
  into v_welcome_stamp, v_program_type, v_points_per_visit
  from public.loyalty_programs lp
  join public.businesses b on b.id = lp.business_id
  where lp.id = p_program_id
    and lp.business_id = p_business_id
    and lp.is_active = true
    and b.status <> 'suspended';

  if not found then
    raise exception 'Active loyalty program not found for business';
  end if;

  v_email := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_phone := nullif(trim(coalesce(p_phone, '')), '');

  -- Serialize concurrent enrollments for the same customer. This closes the
  -- check-then-insert race that produced duplicate-key errors under load.
  v_lock_key := p_business_id::text || ':' || coalesce(v_email, v_phone, 'customer');
  perform pg_advisory_xact_lock(hashtext(v_lock_key));

  if v_email is not null then
    select c.id into v_customer_id
    from public.customers c
    where c.business_id = p_business_id and lower(c.email) = v_email
    limit 1;
  end if;

  if v_customer_id is null and v_phone is not null then
    select c.id into v_customer_id
    from public.customers c
    where c.business_id = p_business_id and c.phone = v_phone
    limit 1;
  end if;

  if v_customer_id is null then
    begin
      insert into public.customers (business_id, full_name, email, phone)
      values (p_business_id, trim(p_full_name), v_email, v_phone)
      returning id into v_customer_id;
    exception when unique_violation then
      -- Another transaction inserted the same customer first.
      if v_email is not null then
        select c.id into v_customer_id
        from public.customers c
        where c.business_id = p_business_id and lower(c.email) = v_email
        limit 1;
      end if;
      if v_customer_id is null and v_phone is not null then
        select c.id into v_customer_id
        from public.customers c
        where c.business_id = p_business_id and c.phone = v_phone
        limit 1;
      end if;
      if v_customer_id is null then
        raise;
      end if;
    end;
  end if;

  select cc.id, cc.card_code, cc.public_token, cc.stamp_balance, cc.points_balance
  into v_card_id, v_card_code, v_public_token, v_stamp_balance, v_points_balance
  from public.customer_cards cc
  where cc.business_id = p_business_id
    and cc.customer_id = v_customer_id
    and cc.program_id = p_program_id
  limit 1;

  if v_card_id is null then
    v_is_new := true;
    v_stamp_balance := 0;
    v_points_balance := 0;

    if v_welcome_stamp and v_program_type = 'stamps' then
      v_stamp_balance := 1;
    elsif v_welcome_stamp and v_program_type = 'points' then
      v_points_balance := v_points_per_visit;
    end if;

    insert into public.customer_cards (
      business_id, customer_id, program_id, card_code, public_token,
      stamp_balance, points_balance, lifetime_stamps, lifetime_points
    )
    values (
      p_business_id, v_customer_id, p_program_id, p_card_code, p_public_token,
      v_stamp_balance, v_points_balance, v_stamp_balance, v_points_balance
    )
    returning id, customer_cards.card_code, customer_cards.public_token
    into v_card_id, v_card_code, v_public_token;

    if v_welcome_stamp then
      insert into public.loyalty_transactions (
        business_id, customer_card_id, staff_user_id, transaction_type,
        stamps_delta, points_delta, idempotency_key, note
      )
      values (
        p_business_id, v_card_id, null, 'welcome_stamp',
        case when v_program_type = 'stamps' then 1 else 0 end,
        case when v_program_type = 'points' then v_points_per_visit else 0 end,
        'welcome:' || v_card_id::text,
        'Welcome bonus on enrollment'
      );
    end if;

    insert into public.audit_logs (business_id, actor_user_id, action, target_type, target_id, metadata)
    values (
      p_business_id, null, 'customer.enrolled', 'customer_card', v_card_id,
      jsonb_build_object('welcome_stamp', v_welcome_stamp)
    );
  end if;

  return query select v_customer_id, v_card_id, v_card_code, v_public_token, v_stamp_balance, v_points_balance, v_is_new;
end;
$$;

revoke all on function public.enroll_customer_with_card(uuid, uuid, text, text, text, text, text) from public;
revoke all on function public.enroll_customer_with_card(uuid, uuid, text, text, text, text, text) from anon, authenticated;
grant execute on function public.enroll_customer_with_card(uuid, uuid, text, text, text, text, text) to service_role;

-- ----------------------------------------------------------------------------
-- 6. Dashboard metrics without shipping every transaction row to the server
-- ----------------------------------------------------------------------------
create or replace function public.business_dashboard_metrics(p_business_id uuid)
returns table (
  total_customers bigint,
  total_stamps_awarded bigint,
  total_rewards_redeemed bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select
    (select count(*) from public.customers c where c.business_id = p_business_id),
    (select coalesce(sum(lt.stamps_delta), 0) from public.loyalty_transactions lt
      where lt.business_id = p_business_id and lt.stamps_delta > 0),
    (select count(*) from public.redemptions r where r.business_id = p_business_id);
$$;

revoke all on function public.business_dashboard_metrics(uuid) from public;
revoke all on function public.business_dashboard_metrics(uuid) from anon, authenticated;
grant execute on function public.business_dashboard_metrics(uuid) to service_role;

-- ----------------------------------------------------------------------------
-- 7. Helpful indexes for dashboard / staff workloads at scale
-- ----------------------------------------------------------------------------
create index if not exists idx_loyalty_transactions_business_created
  on public.loyalty_transactions (business_id, created_at desc);
create index if not exists idx_customer_cards_business_created
  on public.customer_cards (business_id, created_at desc);
create index if not exists idx_customers_business_created
  on public.customers (business_id, created_at desc);
create index if not exists idx_rewards_card_status
  on public.rewards (customer_card_id, status);
create index if not exists idx_redemptions_business
  on public.redemptions (business_id, redeemed_at desc);
create index if not exists idx_loyalty_transactions_business_idempotency
  on public.loyalty_transactions (business_id, idempotency_key);
