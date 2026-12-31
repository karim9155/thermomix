-- ============================================================
-- INOCASA / Thermomix Tunisie — "Plan du succès", step 4: promotions
-- Run this AFTER 0045_earning_program.sql. Safe to run again.
-- ============================================================

-- Conseiller → Junior Team Leader: jtl_sales Thermomix sold and
--   jtl_recruits recruits over jtl_months calendar months in a row, plus
--   a signed letter of intent.
-- Junior Team Leader → Team Leader: tl_sales and tl_recruits EVERY month,
--   tl_months months in a row.
-- Team Leader keeps the grade with those same monthly figures in at least
--   tl_months of the last tl_window full months.
--
--   * Sales count on their INVOICE date, recruits on the day they became
--     active; only since the plan started and the current grade began.
--     Imported sales, and those that paid an Earning Program, don't count.
--   * What was reached stays reached, even if the admin looks later.
--   * The database only says who qualifies. The admin confirms, and the
--     new grade starts that day: nothing already paid is revalued.
--   * Confirming a Team Leader pays the nomination bonus to them, and the
--     Promote Out bonus to the closest Team Leader above; once per person,
--     and without the monthly activity rule.

alter table public.success_plan
  add column if not exists jtl_sales    int not null default 9 check (jtl_sales >= 0),
  add column if not exists jtl_recruits int not null default 3 check (jtl_recruits >= 0),
  add column if not exists jtl_months   int not null default 3 check (jtl_months between 1 and 24),
  add column if not exists tl_sales     int not null default 2 check (tl_sales >= 0),
  add column if not exists tl_recruits  int not null default 2 check (tl_recruits >= 0),
  add column if not exists tl_months    int not null default 3 check (tl_months between 1 and 24),
  add column if not exists tl_window    int not null default 6 check (tl_window between 1 and 24);

alter table public.success_plan drop constraint if exists success_plan_tl_window_check1;
alter table public.success_plan
  add constraint success_plan_tl_window_check1 check (tl_window >= tl_months);

-- Day the letter of intent towards Junior Team Leader was signed.
alter table public.advisors add column if not exists letter_of_intent_on date;

alter table public.success_plan_bonuses drop constraint if exists success_plan_bonuses_kind_check;
alter table public.success_plan_bonuses add constraint success_plan_bonuses_kind_check
  check (kind in ('vente', 'palier', 'recrutement', 'equipe', 'nomination', 'promote_out'));

alter table public.commission_entries drop constraint if exists commission_entries_kind_check;
alter table public.commission_entries add constraint commission_entries_kind_check
  check (kind in ('vente', 'recrutement', 'challenge', 'ajustement', 'report', 'installation',
                  'palier', 'equipe', 'nomination', 'promote_out'));

-- ---------- FIGURES ----------

/**
 * The day a recruit became active, as a new recruit of the plan: past
 * Newcomer and with a first sale. Null if they aren't, or if they already
 * sold before the plan.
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
     and f.first_sale >= success_plan_start()
$$;

/** Personal sales and new recruits per month, from p_from to today. */
create or replace function public.success_plan_monthly(p_advisor uuid, p_from date)
returns table (month date, sales int, recruits int)
language sql stable set search_path = public as $$
  with sold as (
    select s.sold_month as month, sum(s.robots - coalesce(e.robots, 0))::int as n
      from success_plan_sales s
      left join earning_program_sales e on e.order_id = s.order_id and e.advisor_id = s.advisor_id
     where s.advisor_id = p_advisor and not s.exempt and s.sold_on >= p_from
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

-- ---------- WHO QUALIFIES ----------

/**
 * Where each Conseiller, Junior Team Leader and Team Leader stands, or
 * just one of them. Empty until the plan has started.
 *
 *   sales, recruits  Conseiller: over the best-placed run of jtl_months
 *                    (the one that qualified, else the current one)
 *   months_met       JTL: months in a row reached so far
 *                    TL:  months reached among the last tl_window full ones
 *   judged_on        TL:  first day the grade can be lost
 *   qualified        Conseiller, JTL: ready for the next grade
 *   below            TL:  no longer meets what keeps the grade
 */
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
           greatest(success_plan_start(),
             (select max((h.effective_at at time zone 'Africa/Tunis')::date)
                from advisor_grade_history h
               where h.advisor_id = v.user_id and h.to_grade_id = v.grade_id)) as since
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

-- ---------- PAYING THE ONE-OFF BONUSES ----------
-- Same as 0044, except that nomination and promote_out don't wait for
-- their advisor to sell.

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

  if not b.cancelled and b.kind in ('nomination', 'promote_out') then
    release := b.event_date;
  elsif not b.cancelled then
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

-- ---------- CONFIRMING ----------

create or replace function public.success_plan_set_grade(
  p_advisor uuid, p_key text, p_reason text, p_actor uuid
)
returns void language plpgsql set search_path = public as $$
declare
  target uuid;
begin
  select id into target from grades where plan_key = p_key;
  -- Always after the grade they hold now, which may date from today.
  insert into advisor_grade_history (advisor_id, from_grade_id, to_grade_id, reason, changed_by, effective_at)
  select p_advisor, a.grade_id, target, p_reason, p_actor,
         greatest((tunis_today() + time '12:00') at time zone 'Africa/Tunis',
                  (select max(effective_at) + interval '1 second'
                     from advisor_grade_history where advisor_id = p_advisor))
    from advisors a where a.user_id = p_advisor;
  update advisors set grade_id = target where user_id = p_advisor;

  -- The month's steps go by the grade held at its end.
  perform success_plan_sync_steps(p_advisor, date_trunc('month', tunis_today())::date, p_actor);
end;
$$;

/**
 * Confirms a promotion to the next grade. Messages starting with "promo:"
 * are meant for the admin's screen.
 */
create or replace function public.success_plan_promote(p_advisor uuid, p_letter date, p_actor uuid)
returns void language plpgsql set search_path = public as $$
declare
  s       record;
  p       success_plan;
  rule    success_plan_rules;
  today   date := tunis_today();
  month   date := date_trunc('month', tunis_today())::date;
  person  text;
  leader  uuid;
  grade   uuid;
  seen    uuid[];
begin
  perform pg_advisory_xact_lock(hashtext('commission:plan'));
  if success_plan_start() is null then
    raise exception 'promo:Le Plan du succès n''a pas encore démarré.';
  end if;
  select * into p from success_plan;
  select * into s from success_plan_promotion_status(p_advisor);
  if s.advisor_id is null or s.plan_key = 'tl' then
    raise exception 'promo:Aucune promotion possible depuis son grade actuel.';
  end if;
  if not s.qualified then
    raise exception 'promo:Les objectifs ne sont pas atteints.';
  end if;

  if s.plan_key = 'conseiller' then
    if p_letter is null then
      raise exception 'promo:Indiquez la date de la lettre d''intention signée.';
    end if;
    if p_letter > today then
      raise exception 'promo:La date de la lettre d''intention est dans le futur.';
    end if;
    update advisors set letter_of_intent_on = p_letter where user_id = p_advisor;
    perform success_plan_set_grade(p_advisor, 'jtl',
      'Promotion : ' || s.sales || ' ventes et ' || s.recruits || ' recrues en ' || p.jtl_months || ' mois',
      p_actor);
    return;
  end if;

  perform success_plan_set_grade(p_advisor, 'tl',
    'Promotion : objectifs mensuels atteints ' || p.tl_months || ' mois de suite', p_actor);
  person := s.prenom || ' ' || s.nom;
  select id into grade from grades where plan_key = 'tl';
  rule := success_plan_rule_at(grade, today);

  -- Once per person: someone who comes back to Team Leader is not paid twice.
  if coalesce(rule.nomination_bonus, 0) > 0
     and not exists (select 1 from success_plan_bonuses where source_key = 'nomination:' || p_advisor) then
    perform success_plan_award('nomination:' || p_advisor, 'nomination', p_advisor, rule.nomination_bonus,
      month, today, null, null, 'Nomination Team Leader', p_actor);
  end if;

  if coalesce(rule.promote_out_bonus, 0) > 0
     and not exists (select 1 from success_plan_bonuses where source_key = 'promote_out:' || p_advisor) then
    leader := p_advisor;
    seen := array[p_advisor];
    loop
      leader := advisor_sponsor_at(leader, today);
      exit when leader is null or leader = any (seen);
      seen := seen || leader;
      if exists (select 1 from grades where id = advisor_grade_at(leader, today) and plan_key = 'tl') then
        perform success_plan_award('promote_out:' || p_advisor, 'promote_out', leader, rule.promote_out_bonus,
          month, today, null, p_advisor, 'Promote Out : ' || person, p_actor);
        exit;
      end if;
    end loop;
  end if;
end;
$$;

/** Confirms that a Team Leader who missed the targets goes back to JTL. */
create or replace function public.success_plan_demote(p_advisor uuid, p_actor uuid)
returns void language plpgsql set search_path = public as $$
declare
  s record;
  p success_plan;
begin
  perform pg_advisory_xact_lock(hashtext('commission:plan'));
  select * into p from success_plan;
  select * into s from success_plan_promotion_status(p_advisor);
  if s.advisor_id is null or not s.below then
    raise exception 'promo:Ce conseiller remplit les conditions de son grade.';
  end if;
  perform success_plan_set_grade(p_advisor, 'jtl',
    'Maintien non atteint : ' || s.months_met || ' mois réussis sur les ' || p.tl_window || ' derniers, '
      || p.tl_months || ' requis', p_actor);
end;
$$;

-- ---------- ACCESS ----------

do $$
declare
  f text;
begin
  foreach f in array array[
    'success_plan_recruit_active_on(uuid)',
    'success_plan_monthly(uuid, date)',
    'success_plan_promotion_status(uuid)',
    'success_plan_settle(uuid, uuid)',
    'success_plan_set_grade(uuid, text, text, uuid)',
    'success_plan_promote(uuid, date, uuid)',
    'success_plan_demote(uuid, uuid)'
  ]
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
