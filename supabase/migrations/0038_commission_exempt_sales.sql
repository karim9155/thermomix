-- ============================================================
-- INOCASA / Thermomix Tunisie — sales that never earn a commission
-- Run this AFTER 0037_vorwerk_client_address_history.sql.
-- ============================================================

-- Sales taken over from the client's Excel files were settled with their
-- advisors before the site existed. They keep their advisor, but must not
-- earn a commission — not now, nor when a remaining instalment is cashed.
alter table public.orders
  add column if not exists commission_exempt boolean not null default false;

-- Same as 0015, except that an exempt sale counts as earning nothing.
create or replace function reconcile_sale_commission(p_order uuid, p_actor uuid)
returns void language plpgsql as $$
declare
  o         orders;
  paid      boolean;
  ev        date;
  robots    int := 0;
  rule      commission_rules;
  expected  numeric := 0;
  rec       record;
  delta     numeric;
  line_date date;
begin
  perform pg_advisory_xact_lock(hashtext('commission:vente:' || p_order::text));

  select * into o from orders where id = p_order;
  if not found then
    return;
  end if;

  paid := o.advisor_id is not null and not o.commission_exempt and order_is_fully_paid(o);

  if paid then
    ev := coalesce((o.paid_at at time zone 'Africa/Tunis')::date, tunis_today());

    select coalesce(sum(oi.quantity), 0) into robots
      from order_items oi
      join products p on p.sku = oi.sku
     where oi.order_id = o.id and p.category = 'robot';

    rule := commission_rule_at(advisor_grade_at(o.advisor_id, ev), ev);
    expected := robots * coalesce(rule.robot_sale_bonus, 0);
  end if;

  for rec in
    select advisor_id, sum(amount) as total
      from commission_entries
     where order_id = o.id and kind = 'vente'
     group by advisor_id
    union
    select o.advisor_id, 0
     where paid
       and not exists (
         select 1 from commission_entries
          where order_id = o.id and kind = 'vente' and advisor_id = o.advisor_id
       )
  loop
    delta := (case when paid and rec.advisor_id = o.advisor_id then expected else 0 end) - rec.total;
    continue when delta = 0;

    -- A gain is dated on the day the sale was paid; a clawback on the
    -- day it happened.
    line_date := case when delta > 0 then ev else tunis_today() end;

    insert into commission_entries
      (advisor_id, period_month, kind, amount, event_date, order_id, label, details, created_by)
    values (
      rec.advisor_id,
      commission_period_for(line_date),
      'vente',
      delta,
      line_date,
      o.id,
      case when delta > 0
        then 'Prime de vente ' || o.reference
        else 'Reprise sur vente ' || o.reference
      end,
      jsonb_build_object('reference', o.reference, 'robots', robots),
      p_actor
    );
  end loop;

  if o.advisor_id is not null then
    perform reconcile_recruitment_bonus(o.advisor_id, p_actor);
  end if;
end;
$$;

-- Same as 0015, except for recruits whose first sale was an exempt one.
create or replace function reconcile_recruitment_bonus(p_recruit uuid, p_actor uuid)
returns void language plpgsql as $$
declare
  first_sale record;
  net        numeric;
  sponsor    uuid;
  recruit    record;
  rule       commission_rules;
  rec        record;
begin
  perform pg_advisory_xact_lock(hashtext('commission:recrutement:' || p_recruit::text));

  select coalesce(sum(amount), 0) into net
    from commission_entries
   where recruit_id = p_recruit and kind = 'recrutement';

  -- A recruit who already sold before the site was in use had their first
  -- sale then: nothing they sell now is a "first sale".
  if net = 0 and exists (
    select 1 from orders where advisor_id = p_recruit and commission_exempt
  ) then
    return;
  end if;

  select o.id, o.reference,
         coalesce((o.paid_at at time zone 'Africa/Tunis')::date, tunis_today()) as ev
    into first_sale
    from orders o
   where o.advisor_id = p_recruit and order_is_fully_paid(o)
   order by o.paid_at nulls last, o.created_at
   limit 1;

  if first_sale.id is not null then
    if net > 0 then
      return; -- already awarded
    end if;

    select sponsor_id, prenom, nom into recruit from advisors where user_id = p_recruit;
    sponsor := recruit.sponsor_id;
    if sponsor is null then
      return; -- a founding advisor has nobody to reward
    end if;

    rule := commission_rule_at(advisor_grade_at(sponsor, first_sale.ev), first_sale.ev);
    if coalesce(rule.recruitment_bonus, 0) <= 0 then
      return;
    end if;

    insert into commission_entries
      (advisor_id, period_month, kind, amount, event_date, order_id, recruit_id, label, details, created_by)
    values (
      sponsor,
      commission_period_for(first_sale.ev),
      'recrutement',
      rule.recruitment_bonus,
      first_sale.ev,
      first_sale.id,
      p_recruit,
      'Bonus de recrutement : ' || recruit.prenom || ' ' || recruit.nom,
      jsonb_build_object('reference', first_sale.reference),
      p_actor
    );
    return;
  end if;

  -- No paid sale any more: take back whatever is still standing, from
  -- whoever received it.
  for rec in
    select advisor_id, sum(amount) as total
      from commission_entries
     where recruit_id = p_recruit and kind = 'recrutement'
     group by advisor_id
    having sum(amount) <> 0
  loop
    insert into commission_entries
      (advisor_id, period_month, kind, amount, event_date, recruit_id, label, created_by)
    values (
      rec.advisor_id,
      commission_period_for(tunis_today()),
      'recrutement',
      -rec.total,
      tunis_today(),
      p_recruit,
      'Reprise du bonus de recrutement',
      p_actor
    );
  end loop;
end;
$$;

notify pgrst, 'reload schema';
