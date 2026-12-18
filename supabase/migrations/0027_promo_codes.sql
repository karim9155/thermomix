-- ============================================================
-- INOCASA / Thermomix Tunisie — promo codes at checkout
-- Run this AFTER 0026_devis.sql.
-- ============================================================

-- A code the customer types at checkout for a discount on the products
-- (never on delivery or the stamp). The discount lands in
-- orders.discount_ttc (0026) like a devis discount; the code is recorded
-- on the order as it was typed.

create table if not exists public.promo_codes (
  id                uuid primary key default gen_random_uuid(),
  code              text not null check (code ~ '^[A-Z0-9_-]{3,30}$'),
  description       text,
  kind              text not null check (kind in ('pourcentage', 'montant')),
  -- Percent (1–90) or TND, tax included.
  value             numeric(12, 3) not null check (value > 0),
  -- Only these products count towards and receive the discount; null = all.
  category          text check (category in ('robot', 'accessoire')),
  -- Products TTC (in the category, if any) the cart must reach.
  min_order_ttc     numeric(12, 3) not null default 0 check (min_order_ttc >= 0),
  starts_on         date,
  ends_on           date,
  -- Total orders allowed with this code; null = no limit.
  max_uses          int check (max_uses is null or max_uses > 0),
  uses              int not null default 0 check (uses >= 0),
  once_per_customer boolean not null default true,
  active            boolean not null default true,
  created_at        timestamptz not null default now(),
  constraint promo_codes_percent_check check (kind <> 'pourcentage' or value <= 90),
  constraint promo_codes_dates_check check (starts_on is null or ends_on is null or starts_on <= ends_on)
);

create unique index if not exists promo_codes_code_idx on public.promo_codes (code);

alter table public.promo_codes enable row level security;
-- Intentionally no policies — service-role only (checked by the API).

alter table public.orders
  add column if not exists promo_code_id uuid references public.promo_codes(id) on delete set null,
  add column if not exists promo_code text;

create index if not exists orders_promo_code_idx on public.orders (promo_code_id) where promo_code_id is not null;

-- Takes one use of a code, atomically: false once max_uses is reached, so
-- two customers can't both take the last use.
create or replace function public.claim_promo_code(p_id uuid)
returns boolean
language plpgsql
set search_path = public
as $$
declare
  v_found uuid;
begin
  update promo_codes
     set uses = uses + 1
   where id = p_id
     and active
     and (max_uses is null or uses < max_uses)
  returning id into v_found;
  return v_found is not null;
end;
$$;

-- Gives a use back (order creation failed after the claim).
create or replace function public.release_promo_code(p_id uuid)
returns void
language sql
set search_path = public
as $$
  update promo_codes set uses = greatest(uses - 1, 0) where id = p_id;
$$;

revoke all on function public.claim_promo_code(uuid) from public, anon, authenticated;
revoke all on function public.release_promo_code(uuid) from public, anon, authenticated;
grant execute on function public.claim_promo_code(uuid) to service_role;
grant execute on function public.release_promo_code(uuid) to service_role;

notify pgrst, 'reload schema';
