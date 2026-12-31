-- ============================================================
-- INOCASA / Thermomix Tunisie — "Plan du succès", step 3:
-- Earning Program (newcomers)
-- Run this AFTER 0044_success_plan_bonuses.sql. Safe to run again.
-- ============================================================

-- A newcomer earns their own Thermomix: ep_sales sold within ep_days days
-- of their first workshop, and it is free. If they stop before, each
-- sale has taken an equal share off its price.
--
--   * The clock starts on the first workshop marked done; never before
--     the plan itself, nor before the advisor became a newcomer.
--   * Sales count on their INVOICE date, like all progress in the plan.
--   * Those sales pay no cash. Any sale beyond them does.
--   * Nothing ends by itself: the admin closes the program, once the
--     sales that count are fully paid, and the newcomer becomes
--     Conseiller. The date is the day it was earned, not the day the
--     admin clicked, so a late click costs the advisor nothing.

create table if not exists public.earning_programs (
  advisor_id      uuid primary key references public.advisors(user_id) on delete restrict,
  -- gagne: goal reached, Thermomix free. achat: bought at the reduced
  -- price. abandon: left without one; can still be closed again later.
  outcome         text not null check (outcome in ('gagne', 'achat', 'abandon')),
  started_on      date,
  last_day        date,
  sales           int not null,
  -- What the newcomer pays; null when they take none.
  price           numeric(10,3),
  -- The order that hands the Thermomix over, if there is one.
  order_reference text,
  -- First day as Conseiller; null for an abandon.
  effective_on    date,
  closed_by       uuid references auth.users(id) on delete set null,
  closed_at       timestamptz not null default now()
);

alter table public.earning_programs enable row level security;
-- Intentionally no policies — service-role only.

-- The Thermomix, per order, that were "paid" by the program: no cash.
create table if not exists public.earning_program_sales (
  order_id   uuid primary key references public.orders(id) on delete restrict,
  advisor_id uuid not null references public.earning_programs(advisor_id) on delete cascade,
  robots     int not null check (robots > 0)
);

create index if not exists earning_program_sales_advisor_idx
  on public.earning_program_sales (advisor_id);

alter table public.earning_program_sales enable row level security;
-- Intentionally no policies — service-role only.

-- ---------- PROGRESS ----------

/** First day of a newcomer's program, or null while it hasn't begun. */
create or replace function public.earning_program_start(p_advisor uuid)
returns date language sql stable set search_path = public as $$
  select greatest(
           w.first_day,
           success_plan_start(),
           -- greatest() skips nulls: an advisor without history is fine.
           (select max((h.effective_at at time zone 'Africa/Tunis')::date)
              from advisor_grade_history h
              join grades g on g.id = h.to_grade_id
             where h.advisor_id = p_advisor and g.plan_key = 'newcomer')
         )
    from (
      select min((scheduled_at at time zone 'Africa/Tunis')::date) as first_day
        from workshops
       where advisor_id = p_advisor and status = 'effectue'
    ) w
   where w.first_day is not null and success_plan_start() is not null
$$;

/** The sales that count, oldest first, up to the goal. */
create or replace function public.earning_program_sales_of(p_advisor uuid)
returns table (order_id uuid, reference text, sold_on date, counted int, paid boolean)
language sql stable set search_path = public as $$
  select t.order_id, t.reference, t.sold_on,
         least(t.robots, t.goal - t.before)::int, t.paid
    from (
      select s.order_id, s.reference, s.sold_on, s.robots, s.paid, p.ep_sales as goal,
             coalesce(sum(s.robots) over (
               order by s.sold_on, s.order_id
               rows between unbounded preceding and 1 preceding), 0) as before
        from success_plan_sales s
       cross join success_plan p
       cross join lateral (select earning_program_start(p_advisor) as first_day) w
       where s.advisor_id = p_advisor
         and not s.exempt
         and s.sold_on between w.first_day and w.first_day + p.ep_days
    ) t
   where t.before < t.goal
   order by t.sold_on, t.order_id
$$;

/** Every current newcomer and where they stand. */
create or replace view public.earning_program_progress with (security_invoker = true) as
select a.user_id as advisor_id,
       a.prenom,
       a.nom,
       w.first_day as started_on,
       w.first_day + p.ep_days as last_day,
       p.starts_on as plan_starts_on,
       p.ep_sales as goal,
       p.ep_price as full_price,
       s.sold,
       s.paid,
       case when s.sold >= p.ep_sales then s.last_sale end as reached_on,
       (a.mf is not null or a.rne is not null) as has_legal_status,
       e.outcome
  from public.advisors a
  join public.grades g on g.id = a.grade_id and g.plan_key = 'newcomer'
 cross join public.success_plan p
 cross join lateral (select public.earning_program_start(a.user_id) as first_day) w
 cross join lateral (
   select coalesce(sum(x.counted), 0)::int as sold,
          coalesce(sum(x.counted) filter (where x.paid), 0)::int as paid,
          max(x.sold_on) as last_sale
     from public.earning_program_sales_of(a.user_id) x
 ) s
  left join public.earning_programs e on e.advisor_id = a.user_id;

-- ---------- CASH ONLY BEYOND THE PROGRAM ----------
-- Same as 0044, except that Thermomix counted by the Earning Program
-- earn their seller no cash. Leaders above are paid as usual.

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
  cash     int;
  touched  record;
  rec      record;
begin
  select * into s from success_plan_sales where order_id = p_order;

  if p_covered and s.paid and not s.exempt then
    select prenom, nom into seller from advisors where user_id = s.advisor_id;
    grade := advisor_grade_at(s.advisor_id, s.sold_on);

    -- The seller's own bonus.
    rule := success_plan_rule_at(grade, s.sold_on);
    cash := s.robots - coalesce((
      select robots from earning_program_sales
       where order_id = p_order and advisor_id = s.advisor_id), 0);
    if cash > 0 and coalesce(rule.sale_bonus, 0) > 0 then
      k := 'vente:' || p_order || ':' || s.advisor_id;
      keys := keys || k;
      perform success_plan_award(
        k, 'vente', s.advisor_id, cash * rule.sale_bonus, s.sold_month, s.paid_on,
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

-- ---------- CLOSING ----------

/**
 * Ends a newcomer's program. Messages starting with "ep:" are meant for
 * the admin's screen.
 */
create or replace function public.close_earning_program(
  p_advisor uuid, p_outcome text, p_reference text, p_actor uuid
)
returns void language plpgsql set search_path = public as $$
declare
  pr        earning_program_progress;
  final     numeric;
  effective date;
  at_time   timestamptz;
  target    uuid;
  rec       record;
begin
  perform pg_advisory_xact_lock(hashtext('commission:plan'));

  if success_plan_start() is null then
    raise exception 'ep:Le Plan du succès n''a pas encore démarré.';
  end if;

  select * into pr from earning_program_progress where advisor_id = p_advisor;
  if pr.advisor_id is null then
    raise exception 'ep:Ce conseiller n''est plus Newcomer.';
  end if;
  if p_reference is not null and not exists (select 1 from orders where reference = p_reference) then
    raise exception 'ep:Commande % introuvable.', p_reference;
  end if;

  if p_outcome = 'gagne' then
    if pr.sold < pr.goal then
      raise exception 'ep:L''objectif n''est pas atteint : % vente(s) sur %.', pr.sold, pr.goal;
    end if;
    if not pr.has_legal_status then
      raise exception 'ep:Statut juridique manquant : renseignez le matricule fiscal ou le R.N.E sur sa fiche.';
    end if;
    effective := pr.reached_on;
  elsif p_outcome = 'achat' then
    if pr.sold >= pr.goal then
      raise exception 'ep:L''objectif est atteint : son Thermomix est offert.';
    end if;
    effective := least(tunis_today(), pr.last_day + 1);
  elsif p_outcome <> 'abandon' then
    raise exception 'ep:Issue inconnue.';
  end if;

  -- A share of the price is money: like a bonus, it needs the sale paid.
  if p_outcome <> 'abandon' and pr.paid < pr.sold then
    raise exception 'ep:% des ventes comptées ne sont pas encore entièrement payées.', pr.sold - pr.paid;
  end if;

  if p_outcome <> 'abandon' then
    final := round(pr.full_price * (pr.goal - pr.sold) / pr.goal);
  end if;

  insert into earning_programs
    (advisor_id, outcome, started_on, last_day, sales, price, order_reference, effective_on, closed_by)
  values (p_advisor, p_outcome, pr.started_on, pr.last_day, pr.sold, final, p_reference, effective, p_actor)
  on conflict (advisor_id) do update
    set outcome = excluded.outcome, started_on = excluded.started_on, last_day = excluded.last_day,
        sales = excluded.sales, price = excluded.price, order_reference = excluded.order_reference,
        effective_on = excluded.effective_on, closed_by = excluded.closed_by, closed_at = now();

  if p_outcome = 'abandon' then
    return;
  end if;

  insert into earning_program_sales (order_id, advisor_id, robots)
  select order_id, p_advisor, counted from earning_program_sales_of(p_advisor);

  -- Conseiller from the day it was earned, but always after the grade
  -- they hold now, which may have been given that same day.
  select greatest((effective + time '12:00') at time zone 'Africa/Tunis',
                  max(effective_at) + interval '1 second')
    into at_time
    from advisor_grade_history where advisor_id = p_advisor;
  select id into target from grades where plan_key = 'conseiller';

  insert into advisor_grade_history (advisor_id, from_grade_id, to_grade_id, reason, changed_by, effective_at)
  select p_advisor, grade_id, target,
         case p_outcome
           when 'gagne' then 'Earning Program réussi'
           else 'Earning Program : Thermomix acheté à ' || final || ' TND'
         end,
         p_actor, at_time
    from advisors where user_id = p_advisor;
  update advisors set grade_id = target where user_id = p_advisor;

  -- Sales beyond the program, made since, and the sponsor's bonus.
  for rec in
    select order_id from success_plan_sales
     where advisor_id = p_advisor and sold_on >= effective
     order by sold_on, order_id
  loop
    perform reconcile_sale_commission(rec.order_id, p_actor);
  end loop;
  perform reconcile_recruitment_bonus(p_advisor, p_actor);
end;
$$;

-- ---------- ACCESS ----------

revoke all on public.earning_program_progress from public, anon, authenticated;
grant select on public.earning_program_progress to service_role;

do $$
declare
  f text;
begin
  foreach f in array array[
    'earning_program_start(uuid)',
    'earning_program_sales_of(uuid)',
    'success_plan_sync_order(uuid, boolean, uuid)',
    'close_earning_program(uuid, text, text, uuid)'
  ]
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
