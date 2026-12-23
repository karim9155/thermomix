-- ============================================================
-- One-off: loads the client's Excel history (invoices, serials, plans).
-- Run AFTER migration 0038. Creates a function that the import script
-- calls; drop it once the import is done:
--   drop function public.import_legacy_sales(jsonb, boolean);
-- ============================================================
-- Everything happens in one transaction. With p_commit = false it runs
-- for real, then raises 'dry_run_ok' so that every row is rolled back.

create or replace function public.import_legacy_sales(p jsonb, p_commit boolean default false)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_summary jsonb;
  v_conflict text;
begin
  select string_agg(u.serial_number, ', ') into v_conflict
    from product_units u
    join jsonb_to_recordset(p->'units') as x(serial_number text) on upper(x.serial_number) = upper(u.serial_number)
   where u.status = 'vendu';
  if v_conflict is not null then
    raise exception 'Numéros déjà vendus dans la base : %', v_conflict;
  end if;

  insert into orders (
    id, reference, prenom, nom, telephone, email, cin_mf, adresse, ville, gouvernorat,
    client_adresse, client_ville, client_gouvernorat, client_code_postal,
    notes, payment_method, status, paid_at, delivery_status, delivery_method, delivery_fee,
    subtotal_ht, total_tva, total_ttc, discount_ttc, timbre_fiscal,
    advisor_id, attribution_source, commission_exempt, created_at)
  select
    id, reference, prenom, nom, telephone, email, cin_mf, adresse, ville, gouvernorat,
    client_adresse, client_ville, client_gouvernorat, client_code_postal,
    notes, payment_method, status, paid_at, delivery_status, delivery_method, delivery_fee,
    subtotal_ht, total_tva, total_ttc, discount_ttc, timbre_fiscal,
    advisor_id, case when advisor_id is null then null else 'admin' end, true, created_at
  from jsonb_to_recordset(p->'orders') as x(
    id uuid, reference text, prenom text, nom text, telephone text, email text, cin_mf text,
    adresse text, ville text, gouvernorat text, client_adresse text, client_ville text,
    client_gouvernorat text, client_code_postal text, notes text, payment_method text, status text,
    paid_at timestamptz, delivery_status text, delivery_method text, delivery_fee numeric,
    subtotal_ht numeric, total_tva numeric, total_ttc numeric, discount_ttc numeric,
    timbre_fiscal numeric, advisor_id uuid, created_at timestamptz);

  insert into order_items (order_id, sku, name, invoice_name, price_ht, price_ttc, quantity)
  select order_id, sku, name, invoice_name, price_ht, price_ttc, quantity
  from jsonb_to_recordset(p->'items') as x(
    order_id uuid, sku text, name text, invoice_name text, price_ht numeric, price_ttc numeric, quantity int);

  insert into invoices (kind, order_id, year, seq, number, issued_at, data)
  select 'facture', order_id, year, seq, number, issued_at, data
  from jsonb_to_recordset(p->'invoices') as x(
    order_id uuid, year int, seq int, number text, issued_at timestamptz, data jsonb);

  -- The next invoice of the year follows the last one imported.
  insert into document_counters (kind, year, last_seq)
  select 'facture', year, max(seq)
    from jsonb_to_recordset(p->'invoices') as x(year int, seq int)
   group by year
  on conflict (kind, year) do update set last_seq = greatest(document_counters.last_seq, excluded.last_seq);

  -- Receipts of past payments: year 0, so the site's own numbering is untouched.
  insert into order_payments (id, order_id, amount, paid_on, method, bank_reference, note,
                              receipt_year, receipt_seq, receipt_number)
  select id, order_id, amount, paid_on, method, bank_reference, note, 0, receipt_seq,
         'REPRISE-' || lpad(receipt_seq::text, 5, '0')
  from jsonb_to_recordset(p->'payments') as x(
    id uuid, order_id uuid, amount numeric, paid_on date, method text, bank_reference text, note text, receipt_seq int);

  insert into order_effects (order_id, position, effect_number, amount, due_date, payment_id)
  select order_id, position, effect_number, amount, due_date, payment_id
  from jsonb_to_recordset(p->'effects') as x(
    order_id uuid, position int, effect_number text, amount numeric, due_date date, payment_id uuid);

  insert into product_units (sku, serial_number, status, order_id, sold_at, received_at, vorwerk_invoice, note)
  select sku, serial_number, status, order_id, sold_at, received_at, vorwerk_invoice, note
  from jsonb_to_recordset(p->'units') as x(
    sku text, serial_number text, status text, order_id uuid, sold_at timestamptz,
    received_at date, vorwerk_invoice text, note text)
  on conflict (upper(serial_number)) do update
    set status = excluded.status, order_id = excluded.order_id, sold_at = excluded.sold_at,
        received_at = excluded.received_at, vorwerk_invoice = excluded.vorwerk_invoice, note = excluded.note;

  select jsonb_build_object(
    'orders', (select count(*) from orders where commission_exempt),
    'invoiced', (select sum(order_amount_due(o)) from orders o where o.commission_exempt),
    'invoices', (select count(*) from invoices where kind = 'facture'),
    'units_in_stock', (select stock_quantity from products where sku = '63151'),
    'units_total', (select count(*) from product_units),
    'commissions', (select count(*) from commission_entries),
    'counters', (select jsonb_agg(to_jsonb(c)) from document_counters c)
  ) into v_summary;

  if not p_commit then
    raise exception 'dry_run_ok: %', v_summary;
  end if;
  return v_summary;
end;
$$;

revoke all on function public.import_legacy_sales(jsonb, boolean) from public, anon, authenticated;
grant execute on function public.import_legacy_sales(jsonb, boolean) to service_role;
notify pgrst, 'reload schema';
