-- ============================================================
-- INOCASA / Thermomix Tunisie — installer pay
-- Run this AFTER 0027_promo_codes.sql.
-- ============================================================

-- The installer of a sale is always an advisor. The admin records who
-- installed it, on which day, and what it pays; the pay goes into that
-- advisor's monthly remuneration as an 'installation' line, in the month
-- of the installation. It is earned by doing the installation, not tied
-- to the sale being paid — but a cancelled order takes it back.

alter table public.orders
  add column if not exists installer_id uuid references public.advisors(user_id) on delete restrict,
  add column if not exists installation_fee numeric(10, 3),
  add column if not exists installed_on date;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'orders_installation_check') then
    alter table public.orders add constraint orders_installation_check check (
      (installer_id is null and installation_fee is null and installed_on is null)
      or (installer_id is not null and installation_fee > 0 and installed_on is not null)
    );
  end if;
end $$;

-- A new kind of ledger line.
alter table public.commission_entries drop constraint if exists commission_entries_kind_check;
alter table public.commission_entries add constraint commission_entries_kind_check
  check (kind in ('vente', 'recrutement', 'challenge', 'ajustement', 'report', 'installation'));

-- Brings one order's installation lines in line with the order, like
-- reconcile_sale_commission does for sale bonuses: what each advisor
-- should have for it, minus what the ledger already says, written as a
-- new line (the ledger is append-only). Idempotent.
create or replace function public.reconcile_installation_pay(p_order uuid, p_actor uuid)
returns void
language plpgsql
set search_path = public
as $$
declare
  o orders;
  cancelled boolean;
  rec record;
  delta numeric;
  line_date date;
begin
  select * into o from orders where id = p_order for update;
  if not found then
    return;
  end if;

  cancelled := o.delivery_status = 'annulee' or coalesce(o.sale_status, '') = 'annule';

  for rec in
    select advisor_id, sum(amount) as total
      from commission_entries
     where order_id = o.id and kind = 'installation'
     group by advisor_id
    union
    select o.installer_id, 0
     where o.installer_id is not null
       and not exists (
         select 1 from commission_entries
          where order_id = o.id and kind = 'installation' and advisor_id = o.installer_id
       )
  loop
    delta := (case when not cancelled and rec.advisor_id = o.installer_id then o.installation_fee else 0 end)
             - rec.total;
    continue when delta = 0;

    -- Earned on the day of the installation; taken back on the day it is.
    line_date := case when delta > 0 then o.installed_on else tunis_today() end;

    insert into commission_entries
      (advisor_id, period_month, kind, amount, event_date, order_id, label, details, created_by)
    values (
      rec.advisor_id,
      commission_period_for(line_date),
      'installation',
      delta,
      line_date,
      o.id,
      case when delta > 0
        then 'Installation ' || o.reference
        else 'Reprise installation ' || o.reference
      end,
      jsonb_build_object('reference', o.reference),
      p_actor
    );
  end loop;
end;
$$;

revoke all on function public.reconcile_installation_pay(uuid, uuid) from public, anon, authenticated;
grant execute on function public.reconcile_installation_pay(uuid, uuid) to service_role;

notify pgrst, 'reload schema';
