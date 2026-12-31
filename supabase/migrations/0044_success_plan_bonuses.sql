-- ============================================================
-- INOCASA / Thermomix Tunisie — "Plan du succès", step 2:
-- monthly bonuses
-- Run this AFTER 0043_success_plan.sql. Safe to run again.
-- ============================================================

-- Until success_plan.starts_on is set AND reached, success_plan_start()
-- is null and every function below behaves exactly as before.
--
-- From then on, sales made since that date follow the plan:
--
--   * A sale belongs to the month it was INVOICED in (or fully paid in,
--     if that came first). Its bonuses are paid once it is FULLY PAID.
--   * vente        an amount per Thermomix, by the seller's grade
--   * palier       an extra amount for every N paid Thermomix of a month
--   * recrutement  once per recruit, when they become active
--   * equipe       an amount per Thermomix sold by the team, down to the
--                  next Team Leader, whose own sales are already outside
--   * To receive the bonuses of a month one must have sold in that month.
--     Otherwise they wait for the next month with a sale; never lost.
--
-- Each bonus is one row of success_plan_bonuses: what was earned, for
-- which month. The ledger (commission_entries) stays the only record of
-- what is paid: a bonus still waiting simply has no ledger line yet.
-- Everything here can be run again at any time and only writes what is
-- missing or no longer true.

-- ---------- WHO SPONSORED WHOM, AND WHEN ----------
-- Team bonuses need the tree as it was on the day of the sale. Without
-- this, moving an advisor would hand their past sales to the new leader.

create table if not exists public.advisor_sponsor_history (
  id          bigint generated always as identity primary key,
  advisor_id  uuid not null references public.advisors(user_id) on delete cascade,
  sponsor_id  uuid references public.advisors(user_id) on delete set null,
  since       date not null
);

create index if not exists advisor_sponsor_history_advisor_idx
  on public.advisor_sponsor_history (advisor_id, since desc, id desc);

alter table public.advisor_sponsor_history enable row level security;
-- Intentionally no policies — service-role only.

insert into public.advisor_sponsor_history (advisor_id, sponsor_id, since)
select a.user_id, a.sponsor_id, date '2000-01-01'
  from public.advisors a
 where not exists (
   select 1 from public.advisor_sponsor_history h where h.advisor_id = a.user_id
 );

create or replace function public.advisors_track_sponsor()
returns trigger language plpgsql set search_path = public as $$
begin
  insert into advisor_sponsor_history (advisor_id, sponsor_id, since)
  values (new.user_id, new.sponsor_id, tunis_today());
  return null;
end;
$$;

drop trigger if exists advisors_track_sponsor_insert on public.advisors;
create trigger advisors_track_sponsor_insert
  after insert on public.advisors
  for each row execute function public.advisors_track_sponsor();

drop trigger if exists advisors_track_sponsor_update on public.advisors;
create trigger advisors_track_sponsor_update
  after update of sponsor_id on public.advisors
  for each row when (old.sponsor_id is distinct from new.sponsor_id)
  execute function public.advisors_track_sponsor();

/** An advisor's sponsor on a given day; the first known one before that. */
create or replace function public.advisor_sponsor_at(p_advisor uuid, p_date date)
returns uuid language sql stable set search_path = public as $$
  select sponsor_id
    from advisor_sponsor_history
   where advisor_id = p_advisor
   order by (since <= p_date) desc,
            case when since <= p_date then since end desc,
            case when since <= p_date then id end desc,
            since, id
   limit 1
$$;

-- ---------- BONUSES EARNED ----------

create table if not exists public.success_plan_bonuses (
  id             uuid primary key default gen_random_uuid(),
  -- What the bonus is for, so it can never be recorded twice.
  source_key     text not null unique,
  kind           text not null check (kind in ('vente', 'palier', 'recrutement', 'equipe')),
  advisor_id     uuid not null references public.advisors(user_id) on delete restrict,
  amount         numeric(10,3) not null check (amount > 0),
  -- The month the advisor had to be active in.
  activity_month date not null check (extract(day from activity_month) = 1),
  -- The day it became payable: sale fully paid, recruit active.
  event_date     date not null,
  order_id       uuid references public.orders(id) on delete restrict,
  recruit_id     uuid references public.advisors(user_id) on delete restrict,
  label          text not null,
  cancelled      boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists success_plan_bonuses_advisor_idx on public.success_plan_bonuses (advisor_id);
create index if not exists success_plan_bonuses_order_idx on public.success_plan_bonuses (order_id);
create index if not exists success_plan_bonuses_recruit_idx on public.success_plan_bonuses (recruit_id);

drop trigger if exists success_plan_bonuses_set_updated_at on public.success_plan_bonuses;
create trigger success_plan_bonuses_set_updated_at
  before update on public.success_plan_bonuses
  for each row execute function set_updated_at();

alter table public.success_plan_bonuses enable row level security;
-- Intentionally no policies — service-role only.

alter table public.commission_entries
  add column if not exists plan_bonus_id uuid references public.success_plan_bonuses(id) on delete restrict;

create index if not exists commission_entries_plan_bonus_idx
  on public.commission_entries (plan_bonus_id);

alter table public.commission_entries drop constraint if exists commission_entries_kind_check;
alter table public.commission_entries add constraint commission_entries_kind_check
  check (kind in ('vente', 'recrutement', 'challenge', 'ajustement', 'report', 'installation',
                  'palier', 'equipe'));

-- ---------- HELPERS ----------

/** The plan's first day once it has come; null before, and if not launched. */
create or replace function public.success_plan_start()
returns date language sql stable set search_path = public as $$
  select starts_on from success_plan where starts_on <= tunis_today()
$$;

/** The plan's amounts for a grade in a month. */
create or replace function public.success_plan_rule_at(p_grade uuid, p_date date)
returns public.success_plan_rules language sql stable set search_path = public as $$
  select *
    from success_plan_rules
   where grade_id = p_grade and effective_from <= p_date
   order by effective_from desc
   limit 1
$$;

/** The day an order counts as sold: invoiced, or fully paid if earlier. */
create or replace function public.order_sold_on(o public.orders)
returns date language sql stable set search_path = public as $$
  select (least(
    coalesce(o.invoiced_at,
             (select i.issued_at from invoices i where i.order_id = o.id and i.kind = 'facture')),
    case when order_is_fully_paid(o) then o.paid_at end
  ) at time zone 'Africa/Tunis')::date
$$;

/** Every standing sale of at least one Thermomix by an advisor. */
create or replace view public.success_plan_sales with (security_invoker = true) as
select o.id as order_id,
       o.reference,
       o.advisor_id,
       s.sold_on,
       date_trunc('month', s.sold_on)::date as sold_month,
       r.robots,
       order_is_fully_paid(o) as paid,
       coalesce((o.paid_at at time zone 'Africa/Tunis')::date, s.sold_on) as paid_on,
       o.commission_exempt as exempt
  from public.orders o
 cross join lateral (select public.order_sold_on(o) as sold_on) s
 cross join lateral (
   select coalesce(sum(oi.quantity), 0)::int as robots
     from public.order_items oi
     join public.products p on p.sku = oi.sku
    where oi.order_id = o.id and p.category = 'robot'
 ) r
 where o.advisor_id is not null
   and s.sold_on is not null
   and r.robots > 0
   and not (o.source = 'conseiller' and o.sale_status = 'annule')
   and not (o.source = 'web' and (o.status = 'annulee' or o.delivery_status = 'annulee'));

/** The day an advisor became active in a month, or null if they weren't. */
create or replace function public.success_plan_active_on(p_advisor uuid, p_month date)
returns date language sql stable set search_path = public as $$
  select case
    when (select active_min_sales from success_plan) = 0 then p_month
    else (
      select sold_on
        from (
          select sold_on, sum(robots) over (order by sold_on, order_id) as total
            from success_plan_sales
           where advisor_id = p_advisor and sold_month = p_month
        ) t
       where total >= (select active_min_sales from success_plan)
       order by total
       limit 1
    )
  end
$$;

-- ---------- PAYING A BONUS ----------

/**
 * Brings the ledger in line with one bonus: paid when it stands and the
 * advisor was active in its month or in a later one, taken back otherwise.
 */
create or replace function public.success_plan_settle(p_bonus uuid, p_actor uuid)
returns void language plpgsql set search_path = public as $$
declare
  b         success_plan_bonuses;
  net       numeric;
  release   date;
  delta     numeric;
  line_date date;
begin
  select * into b from success_plan_bonuses where id = p_bonus;

  if not b.cancelled then
    select greatest(b.event_date, a.active_on) into release
      from generate_series(b.activity_month, date_trunc('month', tunis_today()), interval '1 month') m
     cross join lateral (select success_plan_active_on(b.advisor_id, m::date) as active_on) a
     where a.active_on is not null
     order by m
     limit 1;
  end if;

  select coalesce(sum(amount), 0) into net from commission_entries where plan_bonus_id = b.id;
  delta := (case when release is null then 0 else b.amount end) - net;
  if delta = 0 then
    return;
  end if;

  -- A first payment is dated when it became due; corrections, today.
  line_date := case when delta > 0 and net = 0 then release else tunis_today() end;

  insert into commission_entries
    (advisor_id, period_month, kind, amount, event_date, order_id, recruit_id, plan_bonus_id, label, details, created_by)
  values (
    b.advisor_id,
    commission_period_for(line_date),
    b.kind,
    delta,
    line_date,
    b.order_id,
    b.recruit_id,
    b.id,
    case when delta > 0 then b.label else 'Reprise : ' || b.label end,
    jsonb_build_object('mois', to_char(b.activity_month, 'YYYY-MM')),
    p_actor
  );
end;
$$;

/** Records a bonus, or corrects it, and pays it if it can be. */
create or replace function public.success_plan_award(
  p_key text, p_kind text, p_advisor uuid, p_amount numeric, p_month date, p_event date,
  p_order uuid, p_recruit uuid, p_label text, p_actor uuid
)
returns void language plpgsql set search_path = public as $$
declare
  bonus uuid;
begin
  insert into success_plan_bonuses
    (source_key, kind, advisor_id, amount, activity_month, event_date, order_id, recruit_id, label)
  values (p_key, p_kind, p_advisor, p_amount, p_month, p_event, p_order, p_recruit, p_label)
  on conflict (source_key) do update
    set amount = excluded.amount, activity_month = excluded.activity_month,
        event_date = excluded.event_date, order_id = excluded.order_id,
        label = excluded.label, cancelled = false
  returning id into bonus;

  perform success_plan_settle(bonus, p_actor);
end;
$$;

create or replace function public.success_plan_cancel(p_bonus uuid, p_actor uuid)
returns void language plpgsql set search_path = public as $$
begin
  update success_plan_bonuses set cancelled = true where id = p_bonus;
  perform success_plan_settle(p_bonus, p_actor);
end;
$$;

-- ---------- STEPS (every N Thermomix of a month) ----------

/**
 * A step is reached by sales of the same month and paid once enough of
 * them are fully paid. The grade is the one held at the end of the month.
 */
create or replace function public.success_plan_sync_steps(p_advisor uuid, p_month date, p_actor uuid)
returns void language plpgsql set search_path = public as $$
declare
  rule    success_plan_rules;
  reached int := 0;
  due     date;
  rec     record;
  prefix  text := 'palier:' || p_advisor || ':' || to_char(p_month, 'YYYY-MM') || ':';
begin
  rule := success_plan_rule_at(
    advisor_grade_at(p_advisor, (p_month + interval '1 month' - interval '1 day')::date), p_month);

  if p_month >= success_plan_start() and coalesce(rule.step_bonus, 0) > 0 then
    select coalesce(sum(robots), 0) / rule.step_sales into reached
      from success_plan_sales
     where advisor_id = p_advisor and sold_month = p_month and paid and not exempt;
  end if;

  for n in 1..reached loop
    -- The day the payment that completes this step came in.
    select paid_on into due
      from (
        select paid_on, sum(robots) over (order by paid_on, order_id) as total
          from success_plan_sales
         where advisor_id = p_advisor and sold_month = p_month and paid and not exempt
      ) t
     where total >= n * rule.step_sales
     order by total
     limit 1;

    perform success_plan_award(
      prefix || n, 'palier', p_advisor, rule.step_bonus, p_month, due, null, null,
      'Palier de ' || n * rule.step_sales || ' ventes, ' || to_char(p_month, 'MM/YYYY'), p_actor);
  end loop;

  for rec in
    select id from success_plan_bonuses
     where kind = 'palier' and advisor_id = p_advisor and activity_month = p_month
       and not cancelled
       and split_part(source_key, ':', 4)::int > reached
  loop
    perform success_plan_cancel(rec.id, p_actor);
  end loop;
end;
$$;

-- ---------- RECRUITMENT ----------

/**
 * 'recrutement' for one recruit, once: they are past Newcomer (so they
 * have a Thermomix, won or bought) and one sale of theirs is fully paid.
 * It goes to the sponsor of that day.
 *
 * Still open with the client: which recruits are excluded because they
 * were one of a newcomer's 6 Earning Program sales. None is, for now.
 */
create or replace function public.success_plan_sync_recruit(p_recruit uuid, p_actor uuid)
returns void language plpgsql set search_path = public as $$
declare
  recruit   record;
  sale      record;
  since     date;
  active_on date;
  sponsor   uuid;
  amount    numeric := 0;
  k         text;
  rec       record;
begin
  select a.prenom, a.nom, g.plan_key into recruit
    from advisors a join grades g on g.id = a.grade_id
   where a.user_id = p_recruit;

  select order_id, sold_on, paid_on into sale
    from success_plan_sales
   where advisor_id = p_recruit and paid and not exempt and sold_on >= success_plan_start()
   order by paid_on, sold_on, order_id
   limit 1;

  if sale.order_id is not null and recruit.plan_key is distinct from 'newcomer' then
    -- The day they stopped being a newcomer, if they ever were one.
    select max((h.effective_at at time zone 'Africa/Tunis')::date) into since
      from advisor_grade_history h
      join grades g on g.id = h.from_grade_id
     where h.advisor_id = p_recruit and g.plan_key = 'newcomer';

    active_on := greatest(sale.sold_on, since);
    sponsor := advisor_sponsor_at(p_recruit, active_on);
    if sponsor is not null then
      amount := coalesce((success_plan_rule_at(
        advisor_grade_at(sponsor, active_on), active_on)).recruitment_bonus, 0);
    end if;
  end if;

  if amount > 0 then
    k := 'recrutement:' || p_recruit || ':' || sponsor;
    perform success_plan_award(
      k, 'recrutement', sponsor, amount, date_trunc('month', active_on)::date,
      greatest(sale.paid_on, since), sale.order_id, p_recruit,
      'Bonus de recrutement : ' || recruit.prenom || ' ' || recruit.nom, p_actor);
  end if;

  for rec in
    select id from success_plan_bonuses
     where kind = 'recrutement' and recruit_id = p_recruit and not cancelled
       and source_key is distinct from k
  loop
    perform success_plan_cancel(rec.id, p_actor);
  end loop;
end;
$$;

-- ---------- ONE ORDER ----------

/**
 * Everything one order can change under the plan. p_covered says whether
 * it follows the plan at all (see reconcile_sale_commission).
 */
create or replace function public.success_plan_sync_order(p_order uuid, p_covered boolean, p_actor uuid)
returns void language plpgsql set search_path = public as $$
declare
  s        success_plan_sales;
  seller   record;
  rule     success_plan_rules;
  keys     text[] := '{}';
  k        text;
  leader   uuid;
  grade    uuid;
  is_tl    boolean;
  touched  record;
  rec      record;
begin
  select * into s from success_plan_sales where order_id = p_order;

  if p_covered and s.paid and not s.exempt then
    select prenom, nom into seller from advisors where user_id = s.advisor_id;
    grade := advisor_grade_at(s.advisor_id, s.sold_on);

    -- The seller's own bonus.
    rule := success_plan_rule_at(grade, s.sold_on);
    if coalesce(rule.sale_bonus, 0) > 0 then
      k := 'vente:' || p_order || ':' || s.advisor_id;
      keys := keys || k;
      perform success_plan_award(
        k, 'vente', s.advisor_id, s.robots * rule.sale_bonus, s.sold_month, s.paid_on,
        p_order, null, 'Prime de vente ' || s.reference, p_actor);
    end if;

    -- The leaders above, up to the first Team Leader. A Team Leader's own
    -- sales are theirs alone: they have left the group above.
    leader := s.advisor_id;
    loop
      select plan_key = 'tl' into is_tl from grades where id = grade;
      exit when coalesce(is_tl, false);
      leader := advisor_sponsor_at(leader, s.sold_on);
      exit when leader is null;
      k := 'equipe:' || p_order || ':' || leader;
      exit when k = any (keys); -- the tree has no cycles; a dated one could
      grade := advisor_grade_at(leader, s.sold_on);
      rule := success_plan_rule_at(grade, s.sold_on);
      if coalesce(rule.team_sale_bonus, 0) > 0 then
        keys := keys || k;
        perform success_plan_award(
          k, 'equipe', leader, s.robots * rule.team_sale_bonus, s.sold_month, s.paid_on,
          p_order, null, 'Vente d''équipe : ' || seller.prenom || ' ' || seller.nom, p_actor);
      end if;
    end loop;
  end if;

  -- Whatever this order gave before and no longer does.
  for rec in
    select id from success_plan_bonuses
     where order_id = p_order and kind in ('vente', 'equipe') and not cancelled
       and not (source_key = any (keys))
  loop
    perform success_plan_cancel(rec.id, p_actor);
  end loop;

  -- Steps and activity of whoever sells it, or sold it before. Read from
  -- the order itself: a cancelled one is no longer in the sales view, yet
  -- it may have been what made its seller active.
  for touched in
    select advisor_id, activity_month as month from success_plan_bonuses
     where order_id = p_order and kind = 'vente'
    union
    select o.advisor_id, date_trunc('month', order_sold_on(o))::date from orders o
     where o.id = p_order and o.advisor_id is not null and order_sold_on(o) is not null
  loop
    perform success_plan_sync_steps(touched.advisor_id, touched.month, p_actor);
    for rec in
      select id from success_plan_bonuses
       where advisor_id = touched.advisor_id and not cancelled
         and activity_month <= touched.month
    loop
      perform success_plan_settle(rec.id, p_actor);
    end loop;
  end loop;
end;
$$;

-- ---------- THE ENGINE, HANDING OVER TO THE PLAN ----------

/**
 * Same as 0015, except that the plan's own grades follow Conseiller: they
 * can be handed out before the plan starts, and must not earn less, or
 * nothing, in the meantime.
 */
create or replace function public.commission_rule_at(p_grade uuid, p_date date)
returns public.commission_rules language sql stable set search_path = public as $$
  select r.*
    from commission_rules r
   where r.grade_id = coalesce(
           (select c.id
              from grades g, grades c
             where g.id = p_grade
               and g.plan_key in ('newcomer', 'jtl', 'tl')
               and c.plan_key = 'conseiller'),
           p_grade)
     and r.effective_from <= p_date
   order by r.effective_from desc
   limit 1
$$;

-- Same as 0038, except for sales covered by the plan.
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
  covered   boolean := false;
begin
  -- Always the plan's lock first, so two calls can't wait for each other.
  if success_plan_start() is not null then
    perform pg_advisory_xact_lock(hashtext('commission:plan'));
  end if;
  perform pg_advisory_xact_lock(hashtext('commission:vente:' || p_order::text));

  select * into o from orders where id = p_order;
  if not found then
    return;
  end if;

  paid := o.advisor_id is not null and not o.commission_exempt and order_is_fully_paid(o);

  -- A sale made since the plan started follows the plan, unless the old
  -- rules have already paid it.
  covered := coalesce(order_sold_on(o) >= success_plan_start(), false)
    and not exists (
      select 1 from commission_entries
       where order_id = o.id and kind = 'vente' and plan_bonus_id is null
       group by advisor_id
      having sum(amount) <> 0
    );
  paid := paid and not covered;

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
     where order_id = o.id and kind = 'vente' and plan_bonus_id is null
     group by advisor_id
    union
    select o.advisor_id, 0
     where paid
       and not exists (
         select 1 from commission_entries
          where order_id = o.id and kind = 'vente' and plan_bonus_id is null
            and advisor_id = o.advisor_id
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

  if success_plan_start() is not null then
    perform success_plan_sync_order(o.id, covered, p_actor);
  end if;
end;
$$;

-- Same as 0038, except for recruits who first sell under the plan.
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
  if success_plan_start() is not null then
    perform pg_advisory_xact_lock(hashtext('commission:plan'));
  end if;
  perform pg_advisory_xact_lock(hashtext('commission:recrutement:' || p_recruit::text));

  select coalesce(sum(amount), 0) into net
    from commission_entries
   where recruit_id = p_recruit and kind = 'recrutement' and plan_bonus_id is null;

  -- A recruit who already sold before the site was in use had their first
  -- sale then: nothing they sell now is a "first sale".
  if net = 0 and exists (
    select 1 from orders where advisor_id = p_recruit and commission_exempt
  ) then
    return;
  end if;

  select o.id, o.reference, order_sold_on(o) as sold_on,
         coalesce((o.paid_at at time zone 'Africa/Tunis')::date, tunis_today()) as ev
    into first_sale
    from orders o
   where o.advisor_id = p_recruit and order_is_fully_paid(o)
   order by o.paid_at nulls last, o.created_at
   limit 1;

  -- Someone who had not sold before the plan started is the plan's recruit.
  if net = 0 and success_plan_start() is not null
     and (first_sale.id is null or first_sale.sold_on >= success_plan_start()) then
    perform success_plan_sync_recruit(p_recruit, p_actor);
    return;
  end if;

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
     where recruit_id = p_recruit and kind = 'recrutement' and plan_bonus_id is null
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

-- ---------- CATCH-UP ----------

/**
 * Run daily by the cron, and before a month is closed. The order screens
 * already recalculate what they change; this picks up the rest: a web
 * order's invoice, a new grade, a leader who became active.
 */
create or replace function public.settle_success_plan(p_actor uuid)
returns void language plpgsql set search_path = public as $$
declare
  start date := success_plan_start();
  since date;
  rec   record;
begin
  if start is null then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtext('commission:plan'));

  -- Older sales only change through a payment or a cancellation, and
  -- those recalculate the order themselves.
  since := greatest(start, (date_trunc('month', tunis_today()) - interval '3 months')::date);
  for rec in
    select order_id from success_plan_sales
     where sold_on >= start and (sold_on >= since or paid_on >= since)
     order by sold_on, order_id
  loop
    perform reconcile_sale_commission(rec.order_id, p_actor);
  end loop;

  -- Bonuses waiting for their advisor to be active, and recent ones whose
  -- advisor may no longer be.
  for rec in
    select b.id
      from success_plan_bonuses b
     where not b.cancelled
       and (b.activity_month >= since
            or b.id in (select p.id from success_plan_pending p))
  loop
    perform success_plan_settle(rec.id, p_actor);
  end loop;
end;
$$;

-- Same as 0015, plus the catch-up.
create or replace function close_commission_period(p_month date, p_actor uuid)
returns void language plpgsql as $$
declare
  next_month date := (p_month + interval '1 month')::date;
  s          text;
  rec        record;
begin
  if extract(day from p_month) <> 1 then
    raise exception 'Mois invalide.';
  end if;
  if p_month >= date_trunc('month', tunis_today())::date then
    raise exception 'periode_en_cours: le mois en cours ne peut pas être clôturé.';
  end if;

  -- Last catch-up before the month is locked.
  perform settle_success_plan(p_actor);

  perform pg_advisory_xact_lock(hashtext('commission:periode:' || p_month::text));

  insert into commission_periods (month) values (p_month) on conflict do nothing;
  select status into s from commission_periods where month = p_month;
  if s = 'cloturee' then
    return;
  end if;

  insert into commission_periods (month) values (next_month) on conflict do nothing;

  for rec in
    select advisor_id, sum(amount) as total
      from commission_entries
     where period_month = p_month
     group by advisor_id
    having sum(amount) < 0
  loop
    insert into commission_entries
      (advisor_id, period_month, kind, amount, event_date, label, created_by)
    values
      (rec.advisor_id, p_month, 'report', -rec.total, tunis_today(),
       'Solde négatif reporté sur ' || to_char(next_month, 'MM/YYYY'), p_actor),
      (rec.advisor_id, next_month, 'report', rec.total, tunis_today(),
       'Solde négatif reporté de ' || to_char(p_month, 'MM/YYYY'), p_actor);
  end loop;

  update commission_periods
     set status = 'cloturee', closed_at = now(), closed_by = p_actor
   where month = p_month;
end;
$$;

-- Same as 0015, plus the catch-up.
create or replace function close_due_commission_periods()
returns int language plpgsql as $$
declare
  rec    record;
  closed int := 0;
begin
  perform settle_success_plan(null);

  for rec in
    select month from commission_periods
     where status = 'ouverte'
       and (month + interval '1 month' + interval '14 days')::date <= tunis_today()
     order by month
  loop
    perform close_commission_period(rec.month, null);
    closed := closed + 1;
  end loop;
  return closed;
end;
$$;

-- ---------- WAITING BONUSES, FOR THE SCREENS ----------

create or replace view public.success_plan_pending with (security_invoker = true) as
select b.id, b.kind, b.advisor_id, b.amount, b.activity_month, b.event_date, b.label
  from public.success_plan_bonuses b
 where not b.cancelled
   and coalesce((select sum(e.amount) from public.commission_entries e where e.plan_bonus_id = b.id), 0) = 0;

-- ---------- LAUNCH ----------

/**
 * Sets, moves or (with null) removes the launch month. Only possible
 * until the plan has started. Setting it opens the plan's grades, so they
 * can be handed out in time; removing it closes those nobody holds.
 */
create or replace function public.set_success_plan_start(p_date date)
returns void language plpgsql set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('commission:plan'));

  if success_plan_start() is not null then
    raise exception 'plan_demarre: le plan a déjà démarré.';
  end if;
  if p_date is not null and (extract(day from p_date) <> 1 or p_date <= tunis_today()) then
    raise exception 'date_invalide: choisissez un mois à venir.';
  end if;

  update success_plan set starts_on = p_date where id;

  if p_date is not null then
    update grades set is_archived = false where plan_key is not null;
  else
    update grades g set is_archived = true
     where g.plan_key in ('newcomer', 'jtl', 'tl')
       and not exists (select 1 from advisors a where a.grade_id = g.id);
  end if;
end;
$$;

-- ---------- ACCESS ----------
-- Only the service role may use any of this.

revoke all on public.success_plan_sales, public.success_plan_pending from public, anon, authenticated;
grant select on public.success_plan_sales, public.success_plan_pending to service_role;

do $$
declare
  f text;
begin
  foreach f in array array[
    'advisors_track_sponsor()',
    'advisor_sponsor_at(uuid, date)',
    'success_plan_start()',
    'success_plan_rule_at(uuid, date)',
    'order_sold_on(public.orders)',
    'success_plan_active_on(uuid, date)',
    'success_plan_settle(uuid, uuid)',
    'success_plan_award(text, text, uuid, numeric, date, date, uuid, uuid, text, uuid)',
    'success_plan_cancel(uuid, uuid)',
    'success_plan_sync_steps(uuid, date, uuid)',
    'success_plan_sync_recruit(uuid, uuid)',
    'success_plan_sync_order(uuid, boolean, uuid)',
    'settle_success_plan(uuid)',
    'set_success_plan_start(date)'
  ]
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
