-- ============================================================
-- INOCASA / Thermomix Tunisie — orders numbered in sequence
-- Run this AFTER 0039_withholding_and_units_off_sale.sql.
-- ============================================================

-- INO-260240: two digits for the year, then a sequence that restarts every
-- year (at least 4 digits). It carries on from the imported sales, whose
-- references already look like this. Orders placed before keep theirs.
create table if not exists public.order_counters (
  year     int primary key,
  last_seq int not null default 0
);

alter table public.order_counters enable row level security;
-- Intentionally no policies — service-role only.

-- Start after the highest number already used in each year. Safe to run
-- again: a counter never goes backwards.
insert into public.order_counters (year, last_seq)
select 2000 + substr(reference, 5, 2)::int, max(substr(reference, 7)::int)
from public.orders
where reference ~ '^INO-2[5-9][0-9]{4}$'
group by 1
on conflict (year) do update
  set last_seq = greatest(order_counters.last_seq, excluded.last_seq);

-- Takes the next number of the current Tunis year. Two orders placed at
-- the same moment wait for each other and get consecutive numbers.
create or replace function public.next_order_reference()
returns text
language plpgsql
set search_path = public
as $$
declare
  v_year int := extract(year from (now() at time zone 'Africa/Tunis'))::int;
  v_seq  int;
begin
  insert into order_counters (year, last_seq)
  values (v_year, 1)
  on conflict (year) do update set last_seq = order_counters.last_seq + 1
  returning last_seq into v_seq;

  -- lpad() would cut a longer number down to 4 digits.
  return 'INO-' || lpad((v_year % 100)::text, 2, '0')
    || lpad(v_seq::text, greatest(4, length(v_seq::text)), '0');
end;
$$;

revoke all on function public.next_order_reference() from public, anon, authenticated;
grant execute on function public.next_order_reference() to service_role;

notify pgrst, 'reload schema';
