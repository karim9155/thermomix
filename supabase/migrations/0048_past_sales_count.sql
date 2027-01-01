-- ============================================================
-- INOCASA / Thermomix Tunisie — "Plan du succès", step 7:
-- sales made before the plan count, launch in the current month
-- Run this AFTER 0047_challenge_awards.sql. Safe to run again.
-- ============================================================

-- The plan starts in a shop that has been selling for a year. Sales taken
-- over from the client's files (orders.commission_exempt) now count
-- towards grades and the Earning Program, on their invoice date.
--
--   * They still earn nothing: no function that pays is changed here.
--   * A Conseiller who never changed grade is judged from their first
--     sale; after a promotion, from the promotion, as before.
--   * A recruit counts on the day they became active, even before the plan.
--   * The sales that paid an Earning Program, and the Thermomix it handed
--     over, never count towards a grade.
--   * A newcomer who was already selling keeps those sales: their days run
--     from the first workshop or the first sale, whichever came first.

-- ---------- PROGRESS TOWARDS GRADES ----------

/** The day from which an advisor's figures count for the next grade. */
create or replace function public.success_plan_progress_since(p_advisor uuid)
returns date language sql stable set search_path = public as $$
  select case
    when h.changed_on is null and f.first_sale < greatest(success_plan_start(), h.given_on)
      then f.first_sale
    else greatest(success_plan_start(), h.changed_on, h.given_on)
  end
    from (
      select max((x.effective_at at time zone 'Africa/Tunis')::date)
               filter (where x.from_grade_id is not null) as changed_on,
             max((x.effective_at at time zone 'Africa/Tunis')::date) as given_on
        from advisor_grade_history x
        join advisors a on a.user_id = x.advisor_id and a.grade_id = x.to_grade_id
       where x.advisor_id = p_advisor
    ) h
   cross join (
     select min(s.sold_on) as first_sale
       from success_plan_sales s
       join advisors a on a.user_id = s.advisor_id
       join grades g on g.id = a.grade_id and g.plan_key = 'conseiller'
      where s.advisor_id = p_advisor and s.exempt
   ) f
$$;

/**
 * The day a recruit became active: past Newcomer and with a first sale.
 * Null if they aren't.
 */
create or replace function public.success_plan_recruit_active_on(p_recruit uuid)
returns date language sql stable set search_path = public as $$
  select greatest(
           f.first_sale,
           (select max((h.effective_at at time zone 'Africa/Tunis')::date)
              from advisor_grade_history h
              join grades g2 on g2.id = h.from_grade_id
             where h.advisor_id = p_recruit and g2.plan_key = 'newcomer')
         )
    from advisors a
    join grades g on g.id = a.grade_id
   cross join lateral (
     select min(s.sold_on) as first_sale from success_plan_sales s where s.advisor_id = p_recruit
   ) f
   where a.user_id = p_recruit
     and g.plan_key is distinct from 'newcomer'
     and f.first_sale is not null
$$;

/** Personal sales and new recruits per month, from p_from to today. */
create or replace function public.success_plan_monthly(p_advisor uuid, p_from date)
returns table (month date, sales int, recruits int)
language sql stable set search_path = public as $$
  with sold as (
    select s.sold_month as month, sum(s.robots - coalesce(e.robots, 0))::int as n
      from success_plan_sales s
      left join earning_program_sales e on e.order_id = s.order_id and e.advisor_id = s.advisor_id
     where s.advisor_id = p_advisor and s.sold_on >= p_from
       and not exists (
         select 1 from earning_programs p
          where p.advisor_id = s.advisor_id and p.order_reference = s.reference
       )
     group by s.sold_month
  ), joined as (
    select date_trunc('month', r.active_on)::date as month, count(*)::int as n
      from (
        select c.advisor_id, success_plan_recruit_active_on(c.advisor_id) as active_on
          from (select distinct advisor_id from advisor_sponsor_history where sponsor_id = p_advisor) c
      ) r
     where r.active_on >= p_from
       and advisor_sponsor_at(r.advisor_id, r.active_on) = p_advisor
     group by 1
  )
  select m::date, coalesce(sold.n, 0), coalesce(joined.n, 0)
    from generate_series(date_trunc('month', p_from), date_trunc('month', tunis_today()), interval '1 month') m
    left join sold on sold.month = m::date
    left join joined on joined.month = m::date
   order by 1
$$;

-- Same as 0046, except for the day it counts from.
create or replace function public.success_plan_promotion_status(p_advisor uuid default null)
returns table (
  advisor_id uuid, prenom text, nom text, plan_key text, since date, months jsonb,
  sales int, recruits int, months_met int, judged_on date, qualified boolean, below boolean
)
language plpgsql stable set search_path = public as $$
#variable_conflict use_column
declare
  p          success_plan;
  a          record;
  m          record;
  this_month date := date_trunc('month', tunis_today())::date;
  first_full date;
  run        int;
  met        boolean;
begin
  if success_plan_start() is null then
    return;
  end if;
  select * into p from success_plan;

  for a in
    select v.user_id, v.prenom, v.nom, g.plan_key,
           success_plan_progress_since(v.user_id) as since
      from advisors v
      join grades g on g.id = v.grade_id
     where g.plan_key in ('conseiller', 'jtl', 'tl')
       and v.status <> 'suspendu'
       and (p_advisor is null or v.user_id = p_advisor)
     order by v.nom, v.prenom
  loop
    advisor_id := a.user_id; prenom := a.prenom; nom := a.nom;
    plan_key := a.plan_key; since := a.since;
    sales := null; recruits := null; months_met := null; judged_on := null;
    qualified := false; below := false;

    select jsonb_agg(jsonb_build_object('month', x.month, 'sales', x.sales, 'recruits', x.recruits,
             'met', x.sales >= p.tl_sales and x.recruits >= p.tl_recruits) order by x.month)
      into months
      from success_plan_monthly(a.user_id, a.since) x;

    if a.plan_key = 'conseiller' then
      select t.s, t.r, t.s >= p.jtl_sales and t.r >= p.jtl_recruits
        into sales, recruits, qualified
        from (
          select (x->>'month')::date as month,
                 sum((x->>'sales')::int) over w as s,
                 sum((x->>'recruits')::int) over w as r
            from jsonb_array_elements(months) x
          window w as (order by (x->>'month')::date rows between p.jtl_months - 1 preceding and current row)
        ) t
       order by (t.s >= p.jtl_sales and t.r >= p.jtl_recruits) desc, t.month desc
       limit 1;

    elsif a.plan_key = 'jtl' then
      run := 0;
      for m in select (x->>'month')::date as month, (x->>'met')::boolean as met
                 from jsonb_array_elements(months) x order by 1
      loop
        -- The month under way can still be reached: it doesn't break a run.
        if m.met then run := run + 1; elsif m.month < this_month then run := 0; end if;
        if run >= p.tl_months then qualified := true; end if;
      end loop;
      months_met := case when qualified then greatest(run, p.tl_months) else run end;

    else
      -- The month of the promotion is not a full one, unless it began then.
      first_full := case when extract(day from a.since) = 1 then a.since
                         else (date_trunc('month', a.since) + interval '1 month')::date end;
      judged_on := (first_full + make_interval(months => p.tl_window))::date;
      select count(*) filter (where (x->>'met')::boolean) into months_met
        from jsonb_array_elements(months) x
       where (x->>'month')::date < this_month
         and (x->>'month')::date >= greatest(first_full, (this_month - make_interval(months => p.tl_window))::date);
      below := tunis_today() >= judged_on and months_met < p.tl_months;
    end if;

    -- Only the latest months are shown.
    select jsonb_agg(t.x order by t.x->>'month') into months
      from (select x from jsonb_array_elements(months) x order by x->>'month' desc limit p.tl_window) t;
    return next;
  end loop;
end;
$$;

-- ---------- EARNING PROGRAM ----------

/** First day of a newcomer's program, or null while it hasn't begun. */
create or replace function public.earning_program_start(p_advisor uuid)
returns date language sql stable set search_path = public as $$
  select case
    when success_plan_start() is null then null
    -- Already selling before the site: nothing starts again from zero.
    when f.first_sale is not null then least(w.first_day, f.first_sale)
    when w.first_day is null then null
    else greatest(
           w.first_day,
           success_plan_start(),
           -- greatest() skips nulls: an advisor without history is fine.
           (select max((h.effective_at at time zone 'Africa/Tunis')::date)
              from advisor_grade_history h
              join grades g on g.id = h.to_grade_id
             where h.advisor_id = p_advisor and g.plan_key = 'newcomer'))
  end
    from (
      select min((scheduled_at at time zone 'Africa/Tunis')::date) as first_day
        from workshops
       where advisor_id = p_advisor and status = 'effectue'
    ) w
   cross join (
     select min(sold_on) as first_sale
       from success_plan_sales
      where advisor_id = p_advisor and exempt
   ) f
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
         and s.sold_on between w.first_day and w.first_day + p.ep_days
    ) t
   where t.before < t.goal
   order by t.sold_on, t.order_id
$$;

-- ---------- LAUNCH ----------

/**
 * Sets, moves or (with null) removes the launch month: this month, which
 * starts the plan at once and for good, or a later one. Setting it opens
 * the plan's grades; removing it closes those nobody holds.
 */
create or replace function public.set_success_plan_start(p_date date)
returns void language plpgsql set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('commission:plan'));

  if success_plan_start() is not null then
    raise exception 'plan_demarre: le plan a déjà démarré.';
  end if;
  if p_date is not null and (extract(day from p_date) <> 1 or p_date < date_trunc('month', tunis_today())) then
    raise exception 'date_invalide: choisissez ce mois-ci ou un mois à venir.';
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

do $$
declare
  f text;
begin
  foreach f in array array[
    'success_plan_progress_since(uuid)',
    'success_plan_recruit_active_on(uuid)',
    'success_plan_monthly(uuid, date)',
    'success_plan_promotion_status(uuid)',
    'earning_program_start(uuid)',
    'earning_program_sales_of(uuid)',
    'set_success_plan_start(date)'
  ]
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
