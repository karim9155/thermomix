-- How a sale was actually paid: espèces, chèque, TPE, virement or
-- versement bancaire, next to the existing methods. Only widens the
-- accepted values: no row changes, and it can be run again safely.

alter table public.orders drop constraint if exists orders_payment_method_check;
alter table public.orders add constraint orders_payment_method_check
  check (payment_method in (
    'livraison', 'en_ligne', 'comptant', 'echelonne', 'precommande', 'facilite',
    'especes', 'cheque', 'carte', 'virement', 'versement'
  ));

alter table public.order_payments drop constraint if exists order_payments_method_check;
alter table public.order_payments add constraint order_payments_method_check
  check (method in ('virement', 'versement', 'especes', 'cheque', 'carte', 'retenue', 'effet'));

alter table public.order_installments drop constraint if exists order_installments_payment_method_check;
alter table public.order_installments add constraint order_installments_payment_method_check
  check (payment_method in ('especes', 'cheque', 'virement', 'versement', 'carte'));

notify pgrst, 'reload schema';
