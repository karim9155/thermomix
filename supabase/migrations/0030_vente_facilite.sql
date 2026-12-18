-- ============================================================
-- INOCASA / Thermomix Tunisie — vente par facilité (kimbiala)
-- Run this AFTER 0029_precommandes.sql.
-- ============================================================

-- Showroom only. The client takes the goods now (invoice issued, stock
-- out) and pays over time: an optional down payment, then a series of
-- bills of exchange (effets, "kimbiala"), each with its own number,
-- amount and due date. Each effect is cashed when it is paid — which
-- records a payment with its receipt (order_payments, migration 0029) —
-- or marked unpaid when it bounces. Once the payments reach the amount
-- due, the order becomes paid on its own, as for a précommande.

alter table public.orders drop constraint if exists orders_payment_method_check;
alter table public.orders add constraint orders_payment_method_check
  check (payment_method in ('livraison', 'en_ligne', 'comptant', 'echelonne', 'precommande', 'facilite'));

-- A payment can now be the cashing of an effect.
alter table public.order_payments drop constraint if exists order_payments_method_check;
alter table public.order_payments add constraint order_payments_method_check
  check (method in ('virement', 'especes', 'cheque', 'carte', 'effet'));

create table if not exists public.order_effects (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references public.orders(id) on delete restrict,
  position      int  not null check (position between 1 and 60),
  -- The number printed on the bill of exchange.
  effect_number text not null check (length(trim(effect_number)) between 1 and 40),
  amount        numeric(12, 3) not null check (amount > 0),
  due_date      date not null,
  -- Set when it is cashed: the payment (and receipt) it became.
  payment_id    uuid unique references public.order_payments(id) on delete restrict,
  -- Returned unpaid by the bank. It can still be cashed later.
  rejected_at   timestamptz,
  reject_note   text,
  created_at    timestamptz not null default now(),
  unique (order_id, position)
);

create index if not exists order_effects_order_idx on public.order_effects (order_id);
create index if not exists order_effects_due_idx on public.order_effects (due_date) where payment_id is null;

alter table public.order_effects enable row level security;
-- Intentionally no policies — service-role only.

-- Cashes one effect: records its payment (numbered receipt, order paid
-- once everything is in) and links it. Under a lock on the effect, so it
-- cannot be cashed twice.
create or replace function public.cash_order_effect(p_effect uuid, p_paid_on date, p_by uuid)
returns public.order_payments
language plpgsql
set search_path = public
as $$
declare
  e   order_effects;
  pay order_payments;
begin
  select * into e from order_effects where id = p_effect for update;
  if not found then
    raise exception 'effet_introuvable: Effet introuvable.';
  end if;
  if e.payment_id is not null then
    raise exception 'effet_encaisse: Cet effet est déjà encaissé.';
  end if;

  pay := record_order_payment(e.order_id, e.amount, p_paid_on, 'effet', e.effect_number, null, p_by);
  update order_effects set payment_id = pay.id where id = e.id;
  return pay;
end;
$$;

-- Cancelling a payment that cashed an effect puts the effect back to
-- unpaid. Same function as 0029, plus that.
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
  -- A précommande's payments are fixed once invoiced. A vente par facilité
  -- is invoiced from the start, so its payments stay correctable.
  if o.payment_method <> 'facilite'
     and exists (select 1 from invoices where order_id = o.id and kind = 'facture') then
    raise exception 'deja_facturee: La commande est déjà facturée : ce paiement ne peut plus être annulé.';
  end if;

  update order_payments
     set cancelled_at = now(), cancelled_by = p_by, cancel_reason = nullif(trim(p_reason), '')
   where id = pay.id;

  update order_effects set payment_id = null where payment_id = pay.id;

  select coalesce(sum(amount), 0) into v_paid
    from order_payments where order_id = o.id and cancelled_at is null;

  if o.status = 'payee' and v_paid < order_amount_due(o) then
    update orders set status = 'en_attente', paid_at = null where id = o.id;
    insert into order_status_history (order_id, from_status, to_status, changed_by)
    values (o.id, 'paiement:payee', 'paiement:en_attente', p_by);
  end if;
end;
$$;

revoke all on function public.cash_order_effect(uuid, date, uuid) from public, anon, authenticated;
revoke all on function public.cancel_order_payment(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.cash_order_effect(uuid, date, uuid) to service_role;
grant execute on function public.cancel_order_payment(uuid, text, uuid) to service_role;

notify pgrst, 'reload schema';
