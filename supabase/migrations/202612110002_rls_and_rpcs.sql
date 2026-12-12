-- ============================================================================
-- Universal Digital Loyalty SaaS - Row Level Security & Atomic RPCs
-- ============================================================================

-- Enable RLS on all 15 tables
alter table public.businesses enable row level security;
alter table public.business_users enable row level security;
alter table public.business_locations enable row level security;
alter table public.customers enable row level security;
alter table public.loyalty_programs enable row level security;
alter table public.card_templates enable row level security;
alter table public.customer_cards enable row level security;
alter table public.loyalty_transactions enable row level security;
alter table public.rewards enable row level security;
alter table public.redemptions enable row level security;
alter table public.wallet_passes enable row level security;
alter table public.subscriptions enable row level security;
alter table public.attribution_events enable row level security;
alter table public.audit_logs enable row level security;
alter table public.background_jobs enable row level security;

-- Helper functions for tenant membership checks
create or replace function public.is_business_member(target_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.business_users bu
    where bu.business_id = target_business_id
      and bu.user_id = auth.uid()
      and bu.is_active = true
  );
$$;

create or replace function public.is_business_admin(target_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.business_users bu
    where bu.business_id = target_business_id
      and bu.user_id = auth.uid()
      and bu.is_active = true
      and bu.role in ('owner', 'manager')
  );
$$;

-- 1. businesses
create policy "businesses_select_member"
  on public.businesses for select
  to authenticated
  using (public.is_business_member(id));

create policy "businesses_update_admin"
  on public.businesses for update
  to authenticated
  using (public.is_business_admin(id))
  with check (public.is_business_admin(id));

-- 2. business_users
create policy "business_users_select_member"
  on public.business_users for select
  to authenticated
  using (public.is_business_member(business_id));

create policy "business_users_manage_admin"
  on public.business_users for all
  to authenticated
  using (public.is_business_admin(business_id))
  with check (public.is_business_admin(business_id));

-- 3. business_locations
create policy "business_locations_select_member"
  on public.business_locations for select
  to authenticated
  using (public.is_business_member(business_id));

create policy "business_locations_manage_admin"
  on public.business_locations for all
  to authenticated
  using (public.is_business_admin(business_id))
  with check (public.is_business_admin(business_id));

-- 4. customers
create policy "customers_select_member"
  on public.customers for select
  to authenticated
  using (public.is_business_member(business_id));

-- 5. loyalty_programs
create policy "loyalty_programs_select_member"
  on public.loyalty_programs for select
  to authenticated
  using (public.is_business_member(business_id));

create policy "loyalty_programs_manage_admin"
  on public.loyalty_programs for all
  to authenticated
  using (public.is_business_admin(business_id))
  with check (public.is_business_admin(business_id));

-- 6. card_templates
create policy "card_templates_select_member"
  on public.card_templates for select
  to authenticated
  using (public.is_business_member(business_id));

create policy "card_templates_manage_admin"
  on public.card_templates for all
  to authenticated
  using (public.is_business_admin(business_id))
  with check (public.is_business_admin(business_id));

-- 7. customer_cards (read-only to authenticated business members; balances mutated ONLY via RPC)
create policy "customer_cards_select_member"
  on public.customer_cards for select
  to authenticated
  using (public.is_business_member(business_id));

-- 8. loyalty_transactions (immutable ledger: read-only to authenticated business members)
create policy "loyalty_transactions_select_member"
  on public.loyalty_transactions for select
  to authenticated
  using (public.is_business_member(business_id));

-- 9. rewards (read-only to authenticated business members; mutated ONLY via RPC)
create policy "rewards_select_member"
  on public.rewards for select
  to authenticated
  using (public.is_business_member(business_id));

-- 10. redemptions (immutable: read-only to authenticated business members)
create policy "redemptions_select_member"
  on public.redemptions for select
  to authenticated
  using (public.is_business_member(business_id));

-- 11. wallet_passes
create policy "wallet_passes_select_member"
  on public.wallet_passes for select
  to authenticated
  using (public.is_business_member(business_id));

-- 12. subscriptions
create policy "subscriptions_select_member"
  on public.subscriptions for select
  to authenticated
  using (public.is_business_member(business_id));

-- 13. attribution_events (admin-only read)
create policy "attribution_events_select_member"
  on public.attribution_events for select
  to authenticated
  using (business_id is not null and public.is_business_admin(business_id));

-- 14. audit_logs (immutable: admin-only read)
create policy "audit_logs_select_admin"
  on public.audit_logs for select
  to authenticated
  using (business_id is not null and public.is_business_admin(business_id));

-- 15. background_jobs (admin-only read)
create policy "background_jobs_select_admin"
  on public.background_jobs for select
  to authenticated
  using (business_id is not null and public.is_business_admin(business_id));

-- ============================================================================
-- ATOMIC RPC: enroll_customer_with_card
-- Called by server-side enrollment API (service_role)
-- ============================================================================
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
begin
  select lp.welcome_stamp, lp.program_type, lp.points_per_visit
  into v_welcome_stamp, v_program_type, v_points_per_visit
  from public.loyalty_programs lp
  where lp.id = p_program_id
    and lp.business_id = p_business_id
    and lp.is_active = true;

  if not found then
    raise exception 'Active loyalty program not found for business';
  end if;

  -- Upsert / match customer within business_id scope
  if p_email is not null and length(trim(p_email)) > 0 then
    select c.id into v_customer_id
    from public.customers c
    where c.business_id = p_business_id and lower(c.email) = lower(trim(p_email))
    limit 1;
  end if;

  if v_customer_id is null and p_phone is not null and length(trim(p_phone)) > 0 then
    select c.id into v_customer_id
    from public.customers c
    where c.business_id = p_business_id and c.phone = trim(p_phone)
    limit 1;
  end if;

  if v_customer_id is null then
    insert into public.customers (business_id, full_name, email, phone)
    values (
      p_business_id,
      trim(p_full_name),
      nullif(lower(trim(coalesce(p_email, ''))), ''),
      nullif(trim(coalesce(p_phone, '')), '')
    )
    returning id into v_customer_id;
  end if;

  -- Check existing card for this customer & program
  select cc.id, cc.card_code, cc.public_token, cc.stamp_balance, cc.points_balance
  into v_card_id, v_card_code, v_public_token, v_stamp_balance, v_points_balance
  from public.customer_cards cc
  where cc.business_id = p_business_id
    and cc.customer_id = v_customer_id
    and cc.program_id = p_program_id
  limit 1;

  if v_card_id is null then
    v_is_new := true;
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

-- ============================================================================
-- ATOMIC RPC: issue_loyalty_transaction
-- Enforces staff membership, idempotency, balance update, and reward unlocking
-- ============================================================================
create or replace function public.issue_loyalty_transaction(
  p_business_id uuid,
  p_customer_card_id uuid,
  p_staff_user_id uuid,
  p_idempotency_key text,
  p_amount integer default 1,
  p_note text default null
)
returns table (
  transaction_id uuid,
  duplicate boolean,
  stamp_balance integer,
  points_balance integer,
  unlocked_reward_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing_tx_id uuid;
  v_card record;
  v_program record;
  v_new_stamps integer;
  v_new_points integer;
  v_stamps_delta integer := 0;
  v_points_delta integer := 0;
  v_tx_type text;
  v_tx_id uuid;
  v_unlocked_reward_id uuid;
begin
  if p_amount < 1 or p_amount > 12 then
    raise exception 'Invalid transaction amount';
  end if;

  -- Verify active staff membership
  if not exists (
    select 1 from public.business_users bu
    where bu.business_id = p_business_id
      and bu.user_id = p_staff_user_id
      and bu.is_active = true
  ) then
    raise exception 'Unauthorized staff member for business';
  end if;

  -- Idempotency check
  select lt.id into v_existing_tx_id
  from public.loyalty_transactions lt
  where lt.business_id = p_business_id
    and lt.idempotency_key = p_idempotency_key
  limit 1;

  if v_existing_tx_id is not null then
    select cc.stamp_balance, cc.points_balance
    into v_new_stamps, v_new_points
    from public.customer_cards cc
    where cc.id = p_customer_card_id and cc.business_id = p_business_id;

    return query select v_existing_tx_id, true, v_new_stamps, v_new_points, null::uuid;
    return;
  end if;

  -- Lock customer card row
  select cc.* into v_card
  from public.customer_cards cc
  where cc.id = p_customer_card_id
    and cc.business_id = p_business_id
    and cc.status = 'active'
  for update;

  if not found then
    raise exception 'Active customer card not found for business';
  end if;

  select lp.* into v_program
  from public.loyalty_programs lp
  where lp.id = v_card.program_id
    and lp.business_id = p_business_id;

  if v_program.program_type = 'stamps' then
    v_tx_type := 'stamp_add';
    v_stamps_delta := p_amount;
    v_new_stamps := v_card.stamp_balance + p_amount;
    v_new_points := v_card.points_balance;
  else
    v_tx_type := 'points_add';
    v_points_delta := p_amount * v_program.points_per_visit;
    v_new_stamps := v_card.stamp_balance;
    v_new_points := v_card.points_balance + v_points_delta;
  end if;

  update public.customer_cards
  set
    stamp_balance = v_new_stamps,
    points_balance = v_new_points,
    lifetime_stamps = lifetime_stamps + v_stamps_delta,
    lifetime_points = lifetime_points + v_points_delta
  where id = v_card.id;

  insert into public.loyalty_transactions (
    business_id, customer_card_id, staff_user_id, transaction_type,
    stamps_delta, points_delta, idempotency_key, note
  )
  values (
    p_business_id, v_card.id, p_staff_user_id, v_tx_type,
    v_stamps_delta, v_points_delta, p_idempotency_key, p_note
  )
  returning id into v_tx_id;

  -- Unlock reward if threshold reached and no unlocked reward already exists
  if (
    (v_program.program_type = 'stamps' and v_new_stamps >= v_program.stamps_required)
    or
    (v_program.program_type = 'points' and v_new_points >= v_program.points_reward_threshold)
  ) then
    if not exists (
      select 1 from public.rewards r
      where r.customer_card_id = v_card.id
        and r.business_id = p_business_id
        and r.status = 'unlocked'
    ) then
      insert into public.rewards (business_id, customer_card_id, program_id, title, status)
      values (p_business_id, v_card.id, v_program.id, v_program.reward_title, 'unlocked')
      returning id into v_unlocked_reward_id;
    end if;
  end if;

  insert into public.audit_logs (business_id, actor_user_id, action, target_type, target_id, metadata)
  values (
    p_business_id, p_staff_user_id, 'loyalty.transaction_issued', 'customer_card', v_card.id,
    jsonb_build_object('transaction_id', v_tx_id, 'stamps_delta', v_stamps_delta, 'points_delta', v_points_delta)
  );

  return query select v_tx_id, false, v_new_stamps, v_new_points, v_unlocked_reward_id;
end;
$$;

-- ============================================================================
-- ATOMIC RPC: redeem_customer_reward
-- Enforces staff membership, idempotency, reward eligibility, and balance deduction
-- ============================================================================
create or replace function public.redeem_customer_reward(
  p_business_id uuid,
  p_reward_id uuid,
  p_staff_user_id uuid,
  p_idempotency_key text
)
returns table (
  redemption_id uuid,
  duplicate boolean,
  stamp_balance integer,
  points_balance integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing_tx_id uuid;
  v_existing_redemption_id uuid;
  v_reward record;
  v_card record;
  v_program record;
  v_new_stamps integer;
  v_new_points integer;
  v_stamps_delta integer := 0;
  v_points_delta integer := 0;
  v_tx_id uuid;
  v_redemption_id uuid;
begin
  if not exists (
    select 1 from public.business_users bu
    where bu.business_id = p_business_id
      and bu.user_id = p_staff_user_id
      and bu.is_active = true
  ) then
    raise exception 'Unauthorized staff member for business';
  end if;

  select lt.id into v_existing_tx_id
  from public.loyalty_transactions lt
  where lt.business_id = p_business_id
    and lt.idempotency_key = p_idempotency_key
  limit 1;

  if v_existing_tx_id is not null then
    select r.id, cc.stamp_balance, cc.points_balance
    into v_existing_redemption_id, v_new_stamps, v_new_points
    from public.redemptions r
    join public.customer_cards cc on cc.id = r.customer_card_id
    where r.transaction_id = v_existing_tx_id
    limit 1;

    return query select v_existing_redemption_id, true, v_new_stamps, v_new_points;
    return;
  end if;

  select rw.* into v_reward
  from public.rewards rw
  where rw.id = p_reward_id
    and rw.business_id = p_business_id
    and rw.status = 'unlocked'
  for update;

  if not found then
    raise exception 'Eligible unlocked reward not found';
  end if;

  select cc.* into v_card
  from public.customer_cards cc
  where cc.id = v_reward.customer_card_id
    and cc.business_id = p_business_id
  for update;

  select lp.* into v_program
  from public.loyalty_programs lp
  where lp.id = v_reward.program_id
    and lp.business_id = p_business_id;

  if v_program.program_type = 'stamps' then
    if v_card.stamp_balance < v_program.stamps_required then
      raise exception 'Insufficient stamps for redemption';
    end if;
    v_stamps_delta := -v_program.stamps_required;
    v_new_stamps := v_card.stamp_balance - v_program.stamps_required;
    v_new_points := v_card.points_balance;
  else
    if v_card.points_balance < v_program.points_reward_threshold then
      raise exception 'Insufficient points for redemption';
    end if;
    v_points_delta := -v_program.points_reward_threshold;
    v_new_stamps := v_card.stamp_balance;
    v_new_points := v_card.points_balance - v_program.points_reward_threshold;
  end if;

  update public.customer_cards
  set stamp_balance = v_new_stamps, points_balance = v_new_points
  where id = v_card.id;

  update public.rewards
  set status = 'redeemed', redeemed_at = now()
  where id = v_reward.id;

  insert into public.loyalty_transactions (
    business_id, customer_card_id, staff_user_id, transaction_type,
    stamps_delta, points_delta, idempotency_key, note
  )
  values (
    p_business_id, v_card.id, p_staff_user_id, 'reward_redeem',
    v_stamps_delta, v_points_delta, p_idempotency_key, 'Redeemed: ' || v_reward.title
  )
  returning id into v_tx_id;

  insert into public.redemptions (
    business_id, reward_id, customer_card_id, staff_user_id, transaction_id
  )
  values (
    p_business_id, v_reward.id, v_card.id, p_staff_user_id, v_tx_id
  )
  returning id into v_redemption_id;

  insert into public.audit_logs (business_id, actor_user_id, action, target_type, target_id, metadata)
  values (
    p_business_id, p_staff_user_id, 'reward.redeemed', 'redemption', v_redemption_id,
    jsonb_build_object('reward_id', v_reward.id, 'customer_card_id', v_card.id)
  );

  return query select v_redemption_id, false, v_new_stamps, v_new_points;
end;
$$;
