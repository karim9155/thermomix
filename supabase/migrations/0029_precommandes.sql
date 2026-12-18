-- ============================================================
-- INOCASA / Thermomix Tunisie — précommandes and payment receipts
-- Run this AFTER 0028_installations.sql.
-- ============================================================

-- A précommande: the client pays by transfers, over time, without taking
-- the goods. Each payment gets a numbered receipt (reçu de paiement). Once
-- the payments reach the amount due, the order becomes paid on its own;
-- only then is it invoiced and delivered.
--
-- order_payments is generic on purpose: the showroom's vente par facilité
-- (next step) records its payments the same way.

-- ---------- ORDERS ----------

alter table public.orders drop constraint if exists orders_payment_method_check;
alter table public.orders add constraint orders_payment_method_check
  check (payment_method in ('livraison', 'en_ligne', 'comptant', 'echelonne', 'precommande'));

-- ---------- RECEIPT NUMBERS ----------
-- Receipts get their own yearly sequence, printed like invoices
-- (000012026 is the first receipt of 2026).

alter table public.document_counters drop constraint if exists document_counters_kind_check;
alter table public.document_counters add constraint document_counters_kind_check
  check (kind in ('facture', 'devis', 'recu'));

-- ---------- PAYMENTS ----------

create table if not exists public.order_payments (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid not null references public.orders(id) on delete restrict,
  amount         numeric(12, 3) not null check (amount > 0),
  paid_on        date not null,
  method         text not null check (method in ('virement', 'especes', 'cheque', 'carte')),
  -- Bank or cheque reference, as written on the transfer slip.
  bank_reference text,
  note           text,
  receipt_year   int  not null,
  receipt_seq    int  not null,
  receipt_number text not null unique,
  recorded_by    uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  -- A payment entered by mistake is cancelled, never deleted: its receipt
  -- number stays used, and the receipt prints as cancelled.
  cancelled_at   timestamptz,
  cancelled_by   uuid references auth.users(id) on delete set null,
  cancel_reason  text,
  unique (receipt_year, receipt_seq)
);

create index if not exists order_payments_order_idx on public.order_payments (order_id);

alter table public.order_payments enable row level security;
-- Intentionally no policies — service-role only.

-- What the client owes for an order: products (net of any discount),
-- delivery and stamp.
create or replace function public.order_amount_due(o public.orders)
returns numeric language sql immutable as $$
  select coalesce(o.total_ttc, 0) + coalesce(o.delivery_fee, 0) + coalesce(o.timbre_fiscal, 0)
$$;

-- Records one payment and numbers its receipt, under a lock on the order
-- so two payments at once cannot overshoot the amount due. When the
-- payments reach it, the order is marked paid. Returns the payment row.
create or replace function public.record_order_payment(
  p_order     uuid,
  p_amount    numeric,
  p_paid_on   date,
  p_method    text,
  p_reference text,
  p_note      text,
  p_by        uuid
)
returns public.order_payments
language plpgsql
set search_path = public
as $$
declare
  o       orders;
  v_paid  numeric;
  v_due   numeric;
  v_year  int := extract(year from (now() at time zone 'Africa/Tunis'))::int;
  v_seq   int;
  v_row   order_payments;
begin
  select * into o from orders where id = p_order for update;
  if not found then
    raise exception 'commande_introuvable: Commande introuvable.';
  end if;
  if o.delivery_status = 'annulee' then
    raise exception 'commande_annulee: Cette commande est annulée.';
  end if;

  select coalesce(sum(amount), 0) into v_paid
    from order_payments where order_id = o.id and cancelled_at is null;
  v_due := order_amount_due(o);

  if p_amount <= 0 then
    raise exception 'montant_invalide: Le montant doit être positif.';
  end if;
  if v_paid + p_amount > v_due then
    raise exception 'montant_trop_eleve: Le paiement dépasse le reste à payer (% DT).', to_char(v_due - v_paid, 'FM999999990.000');
  end if;

  insert into document_counters (kind, year, last_seq)
  values ('recu', v_year, 1)
  on conflict (kind, year) do update set last_seq = document_counters.last_seq + 1
  returning last_seq into v_seq;

  insert into order_payments
    (order_id, amount, paid_on, method, bank_reference, note,
     receipt_year, receipt_seq, receipt_number, recorded_by)
  values
    (o.id, p_amount, p_paid_on, p_method, nullif(trim(p_reference), ''), nullif(trim(p_note), ''),
     v_year, v_seq, lpad(v_seq::text, 5, '0') || v_year::text, p_by)
  returning * into v_row;

  if v_paid + p_amount = v_due and o.status <> 'payee' then
    update orders set status = 'payee', paid_at = now() where id = o.id;
    insert into order_status_history (order_id, from_status, to_status, changed_by)
    values (o.id, 'paiement:' || o.status, 'paiement:payee', p_by);
  end if;

  return v_row;
end;
$$;

-- Cancels one payment. If the order was paid and no longer is, it goes
-- back to unpaid.
create or replace function public.cancel_order_payment(
  p_payment uuid,
  p_reason  text,
  p_by      uuid
)
returns void
language plpgsql
set search_path = public
as $$
declare
  pay    order_payments;
  o      orders;
  v_paid numeric;
begin
  select * into pay from order_payments where id = p_payment;
  if not found then
    raise exception 'paiement_introuvable: Paiement introuvable.';
  end if;
  select * into o from orders where id = pay.order_id for update;
  if pay.cancelled_at is not null then
    return;
  end if;
  if exists (select 1 from invoices where order_id = o.id and kind = 'facture') then
    raise exception 'deja_facturee: La commande est déjà facturée : ce paiement ne peut plus être annulé.';
  end if;

  update order_payments
     set cancelled_at = now(), cancelled_by = p_by, cancel_reason = nullif(trim(p_reason), '')
   where id = pay.id;

  select coalesce(sum(amount), 0) into v_paid
    from order_payments where order_id = o.id and cancelled_at is null;

  if o.status = 'payee' and v_paid < order_amount_due(o) then
    update orders set status = 'en_attente', paid_at = null where id = o.id;
    insert into order_status_history (order_id, from_status, to_status, changed_by)
    values (o.id, 'paiement:payee', 'paiement:en_attente', p_by);
  end if;
end;
$$;

revoke all on function public.order_amount_due(public.orders) from public, anon, authenticated;
revoke all on function public.record_order_payment(uuid, numeric, date, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.cancel_order_payment(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.order_amount_due(public.orders) to service_role;
grant execute on function public.record_order_payment(uuid, numeric, date, text, text, text, uuid) to service_role;
grant execute on function public.cancel_order_payment(uuid, text, uuid) to service_role;

notify pgrst, 'reload schema';
