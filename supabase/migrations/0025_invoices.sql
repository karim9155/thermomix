-- ============================================================
-- INOCASA / Thermomix Tunisie — invoices (and, later, quotes)
-- Run this AFTER 0024_product_units.sql.
-- ============================================================

-- An invoice is issued by the admin from an order and never changes
-- afterwards: everything printed on it is frozen in `data` at issue, so
-- reprinting it next year gives the same document even if the order, the
-- client or the catalogue have moved on.
--
-- Numbering, as on the client's paper invoices: a sequence that restarts
-- every year, printed as 5 digits followed by the year — 000012026 is the
-- first invoice of 2026. Quotes (devis) get their own sequence.

create table if not exists public.document_counters (
  kind     text not null check (kind in ('facture', 'devis')),
  year     int  not null,
  last_seq int  not null default 0,
  primary key (kind, year)
);

alter table public.document_counters enable row level security;
-- Intentionally no policies — service-role only.

create table if not exists public.invoices (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null default 'facture' check (kind in ('facture', 'devis')),
  order_id   uuid references public.orders(id) on delete restrict,
  year       int  not null,
  seq        int  not null,
  number     text not null,
  issued_at  timestamptz not null default now(),
  issued_by  uuid references auth.users(id) on delete set null,
  data       jsonb not null,
  created_at timestamptz not null default now(),
  unique (kind, year, seq),
  unique (kind, number)
);

-- One invoice per order.
create unique index if not exists invoices_one_per_order_idx
  on public.invoices (order_id) where kind = 'facture';

alter table public.invoices enable row level security;
-- Intentionally no policies — service-role only.

-- Takes the next number for `kind` in the current Tunis year and records
-- the document, in one statement-level transaction: two admins issuing at
-- the same moment get consecutive numbers, never the same one, and a
-- failed insert leaves no gap behind.
create or replace function public.issue_document(
  p_kind      text,
  p_order_id  uuid,
  p_data      jsonb,
  p_issued_by uuid
)
returns public.invoices
language plpgsql
set search_path = public
as $$
declare
  v_year int := extract(year from (now() at time zone 'Africa/Tunis'))::int;
  v_seq  int;
  v_row  invoices;
begin
  insert into document_counters (kind, year, last_seq)
  values (p_kind, v_year, 1)
  on conflict (kind, year) do update set last_seq = document_counters.last_seq + 1
  returning last_seq into v_seq;

  insert into invoices (kind, order_id, year, seq, number, issued_by, data)
  values (
    p_kind,
    p_order_id,
    v_year,
    v_seq,
    lpad(v_seq::text, 5, '0') || v_year::text,
    p_issued_by,
    p_data || jsonb_build_object('number', lpad(v_seq::text, 5, '0') || v_year::text)
  )
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.issue_document(text, uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.issue_document(text, uuid, jsonb, uuid) to service_role;

notify pgrst, 'reload schema';
