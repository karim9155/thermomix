-- ============================================================
-- INOCASA / Thermomix Tunisie — "Plan du succès", step 1:
-- the four grades and the plan's settings
-- Run this AFTER 0042_payment_methods.sql. Safe to run again.
-- ============================================================

-- Nothing here changes what an advisor earns today. The commission engine
-- (0015, 0038) keeps reading commission_rules; the plan's own amounts sit
-- in success_plan_rules, unread until the plan is launched, that is until
-- success_plan.starts_on is set. The new grades are archived until then,
-- so nobody can be given one by mistake.

-- ---------- THE FOUR GRADES ----------
-- plan_key is how the code recognises them: names stay editable.

alter table public.grades add column if not exists plan_key text;

alter table public.grades drop constraint if exists grades_plan_key_check;
alter table public.grades add constraint grades_plan_key_check
  check (plan_key in ('newcomer', 'conseiller', 'jtl', 'tl'));

create unique index if not exists grades_plan_key_idx on public.grades (plan_key);

do $$
declare
  chef uuid;
begin
  if exists (select 1 from public.grades where plan_key is not null) then
    return; -- already done
  end if;

  if not exists (select 1 from public.grades where name = 'Conseiller') then
    raise exception 'Grade « Conseiller » introuvable : vérifiez les grades avant de lancer cette migration.';
  end if;

  -- Ranks are unique, so make room first, then number again from 1.
  update public.grades set rank = rank + 1000;

  update public.grades
     set plan_key = 'conseiller', rank = 2, is_archived = false,
         description = 'Recrutement et vente.'
   where name = 'Conseiller';

  -- "Chef d'équipe" was the placeholder second grade. It becomes Team
  -- Leader if nobody has ever held it; otherwise it is left alone.
  select g.id into chef
    from public.grades g
   where g.name = 'Chef d''équipe'
     and not exists (select 1 from public.advisors a where a.grade_id = g.id)
     and not exists (
       select 1 from public.advisor_grade_history h
        where h.to_grade_id = g.id or h.from_grade_id = g.id
     );

  if chef is not null then
    update public.grades
       set plan_key = 'tl', name = 'Team Leader', rank = 4, is_archived = true,
           description = 'Recrutement, vente, formation et Promote Out.'
     where id = chef;
  else
    insert into public.grades (plan_key, name, rank, is_archived, description)
    values ('tl', 'Team Leader', 4, true, 'Recrutement, vente, formation et Promote Out.');
  end if;

  -- Team Leader's month-by-month criteria don't fit these columns; they
  -- come with the promotions step.
  insert into public.grades (plan_key, name, rank, is_archived, description, min_sales, min_recruits, period_months)
  values
    ('newcomer', 'Newcomer', 1, true, 'Gagnez le Thermomix (Earning Program).', 0, 0, 3),
    ('jtl', 'Junior Team Leader', 3, true, 'Formation, vente, recrutement.', 9, 3, 3);

  -- Any other grade goes after the four.
  with others as (
    select id, 4 + row_number() over (order by rank) as new_rank
      from public.grades
     where plan_key is null
  )
  update public.grades g set rank = o.new_rank from others o where o.id = g.id;
end $$;

-- ---------- PLAN SETTINGS ----------
-- One row. starts_on null = not launched. Always the first of a month,
-- because the plan's bonuses are counted per calendar month.

create table if not exists public.success_plan (
  id               boolean primary key default true check (id),
  starts_on        date check (extract(day from starts_on) = 1),
  -- Sales needed in a month to receive that month's bonuses.
  active_min_sales int not null default 1 check (active_min_sales >= 0),
  -- Earning Program: sell ep_sales Thermomix within ep_days days of the
  -- first workshop and your own, worth ep_price, is free.
  ep_days          int not null default 90 check (ep_days >= 1),
  ep_sales         int not null default 6 check (ep_sales >= 1),
  ep_price         numeric(10,3) not null default 5800 check (ep_price > 0),
  updated_at       timestamptz not null default now()
);

insert into public.success_plan (id) values (true) on conflict (id) do nothing;

drop trigger if exists success_plan_set_updated_at on public.success_plan;
create trigger success_plan_set_updated_at
  before update on public.success_plan
  for each row execute function set_updated_at();

alter table public.success_plan enable row level security;
-- Intentionally no policies — service-role only.

-- ---------- PLAN AMOUNTS ----------
-- Per grade and dated, like commission_rules: once the plan runs, a new
-- amount is a new row, so past months are never revalued. The first row
-- of each grade is dated far back and covers the launch month whichever
-- it is.

create table if not exists public.success_plan_rules (
  id                uuid primary key default gen_random_uuid(),
  grade_id          uuid not null references public.grades(id),
  effective_from    date not null check (extract(day from effective_from) = 1),
  -- Per Thermomix sold personally.
  sale_bonus        numeric(10,3) not null default 0 check (sale_bonus >= 0),
  -- Extra step_bonus for every step_sales Thermomix sold in the month.
  step_sales        int not null default 3 check (step_sales >= 1),
  step_bonus        numeric(10,3) not null default 0 check (step_bonus >= 0),
  -- Per recruit who becomes active.
  recruitment_bonus numeric(10,3) not null default 0 check (recruitment_bonus >= 0),
  -- Per Thermomix sold by the team, personal sales excluded.
  team_sale_bonus   numeric(10,3) not null default 0 check (team_sale_bonus >= 0),
  -- Paid once to an advisor who reaches this grade.
  nomination_bonus  numeric(10,3) not null default 0 check (nomination_bonus >= 0),
  -- Paid to a holder of this grade each time someone leaves their group
  -- as a new Team Leader.
  promote_out_bonus numeric(10,3) not null default 0 check (promote_out_bonus >= 0),
  created_by        uuid references auth.users(id) on delete set null,
  created_at        timestamptz not null default now(),
  unique (grade_id, effective_from)
);

alter table public.success_plan_rules enable row level security;
-- Intentionally no policies — service-role only.

-- Newcomers earn a Thermomix, not bonuses: no row for them.
insert into public.success_plan_rules
  (grade_id, effective_from, sale_bonus, step_sales, step_bonus,
   recruitment_bonus, team_sale_bonus, nomination_bonus, promote_out_bonus)
select g.id, date '2000-01-01', v.sale, 3, v.step, v.recruitment, v.team, v.nomination, v.promote_out
  from (values
    ('conseiller', 450,   0, 550,   0,    0,    0),
    ('jtl',        450, 150, 550,   0,    0,    0),
    ('tl',         450, 150, 550, 100, 1000, 2000)
  ) as v (plan_key, sale, step, recruitment, team, nomination, promote_out)
  join public.grades g on g.plan_key = v.plan_key
on conflict (grade_id, effective_from) do nothing;

notify pgrst, 'reload schema';
