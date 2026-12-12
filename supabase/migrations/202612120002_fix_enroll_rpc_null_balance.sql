-- ============================================================================
-- Fix: Reset v_stamp_balance and v_points_balance to 0 when no existing card
-- is found (PL/pgSQL SELECT INTO sets target variables to NULL on 0 rows).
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
