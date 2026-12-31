-- ============================================================
-- INOCASA / Thermomix Tunisie — "Plan du succès", step 6:
-- trips and awards
-- Run this AFTER 0046_promotions.sql, and BEFORE deploying the code that
-- reads the new column. Safe to run again.
-- ============================================================

-- Trips and awards are challenges: dates, a live ranking, a reward, and
-- winners the admin confirms. Two things were missing.
--
-- 1. What Team Leaders are ranked on, read from success_plan_bonuses:
--      equipe       Thermomix sold by the team
--      promote_out  people who left the group as new Team Leaders
-- 2. Keeping a challenge to one grade; null = everyone.

alter table public.challenges drop constraint if exists challenges_metric_check;
alter table public.challenges add constraint challenges_metric_check
  check (metric in ('ventes', 'robots', 'ca', 'recrues', 'equipe', 'promote_out'));

alter table public.challenges
  add column if not exists grade_id uuid references public.grades(id) on delete restrict;

-- Rankings read a date range of bonuses.
create index if not exists success_plan_bonuses_event_idx
  on public.success_plan_bonuses (kind, event_date);

notify pgrst, 'reload schema';
