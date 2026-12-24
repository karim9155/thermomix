-- ============================================================
-- INOCASA / Thermomix Tunisie — after-sales follow-up of machines (SAV)
-- Run this AFTER 0040_order_numbers.sql.
-- ============================================================

-- One case per breakdown of one machine, followed by serial number:
-- received, in repair, repaired, closed. Meanwhile:
--   a client's machine stays on their order (status 'vendu');
--   the shop's own machine is off sale (status 'hors_vente').
-- In an exchange the client gets a machine from the stock, which takes the
-- place of theirs on the order; the broken one becomes the shop's.
create table if not exists public.sav_cases (
  id                  uuid primary key default gen_random_uuid(),
  seq                 bigint generated always as identity unique,
  unit_id             uuid not null references public.product_units(id) on delete restrict,
  -- The client's order when the case was opened; null for a shop machine.
  order_id            uuid references public.orders(id) on delete set null,
  complaint_id        uuid references public.complaints(id) on delete set null,
  client_name         text,
  telephone           text,
  problem             text not null check (length(trim(problem)) between 3 and 2000),
  step                text not null default 'recu' check (step in ('recu', 'en_reparation', 'repare', 'termine')),
  -- rendu: back to the client. stock: for sale again. rebut: beyond repair.
  outcome             text check (outcome in ('rendu', 'stock', 'rebut')),
  replacement_unit_id uuid references public.product_units(id) on delete set null,
  received_on         date not null default current_date,
  closed_at           timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint sav_cases_closed_check check ((step = 'termine') = (outcome is not null and closed_at is not null))
);

create unique index if not exists sav_cases_one_open_idx on public.sav_cases (unit_id) where step <> 'termine';
create index if not exists sav_cases_unit_idx on public.sav_cases (unit_id);
create index if not exists sav_cases_order_idx on public.sav_cases (order_id);
create index if not exists sav_cases_complaint_idx on public.sav_cases (complaint_id);

create table if not exists public.sav_events (
  id          bigint generated always as identity primary key,
  case_id     uuid not null references public.sav_cases(id) on delete cascade,
  label       text not null,
  note        text,
  author_id   uuid references auth.users(id) on delete set null,
  -- Kept as text: a member can leave the team later.
  author_name text not null,
  created_at  timestamptz not null default now()
);

create index if not exists sav_events_case_idx on public.sav_events (case_id, id);

alter table public.sav_cases enable row level security;
alter table public.sav_events enable row level security;
-- Intentionally no policies — service-role only.

drop trigger if exists sav_cases_set_updated_at on public.sav_cases;
create trigger sav_cases_set_updated_at
  before update on public.sav_cases
  for each row execute function public.set_updated_at();

create or replace function public.sav_number(p_seq bigint)
returns text language sql immutable set search_path = public
as $$ select 'SAV-' || lpad(p_seq::text, greatest(5, length(p_seq::text)), '0') $$;

-- ---------- A MACHINE IN REPAIR IS NEVER FOR SALE ----------
-- Whatever puts it back in stock (removed from its order, order
-- cancelled), it stays off sale until its case is closed.
create or replace function public.product_units_sav_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_number text;
begin
  select sav_number(seq) into v_number from sav_cases where unit_id = new.id and step <> 'termine';
  if v_number is null then return new; end if;
  if old.status = 'hors_vente' then
    raise exception 'Cet appareil est en SAV (%) : terminez le dossier pour le remettre en stock.', v_number;
  end if;
  new.status := 'hors_vente';
  new.note := 'En réparation : ' || v_number;
  return new;
end;
$$;

drop trigger if exists product_units_sav_guard on public.product_units;
create trigger product_units_sav_guard
  before update of status on public.product_units
  for each row when (new.status = 'en_stock' and old.status <> 'en_stock')
  execute function public.product_units_sav_guard();

-- ---------- ACTIONS ----------
-- Each one in a single transaction, with the machine locked.

create or replace function public.sav_open(
  p_unit_id uuid, p_problem text, p_client_name text, p_telephone text,
  p_received_on date, p_complaint_id uuid, p_author_id uuid, p_author_name text
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_unit product_units;
  v_case sav_cases;
begin
  select * into v_unit from product_units where id = p_unit_id for update;
  if not found then raise exception 'Appareil introuvable.'; end if;
  if exists (select 1 from sav_cases where unit_id = p_unit_id and step <> 'termine') then
    raise exception 'Cet appareil a déjà un dossier SAV ouvert.';
  end if;

  insert into sav_cases (unit_id, order_id, complaint_id, client_name, telephone, problem, received_on)
  values (p_unit_id, v_unit.order_id, p_complaint_id, nullif(trim(p_client_name), ''), nullif(trim(p_telephone), ''),
          trim(p_problem), p_received_on)
  returning * into v_case;

  if v_unit.status <> 'vendu' then
    update product_units set status = 'hors_vente', note = 'En réparation : ' || sav_number(v_case.seq) where id = p_unit_id;
  end if;

  insert into sav_events (case_id, label, author_id, author_name) values (v_case.id, 'Appareil reçu', p_author_id, p_author_name);
  return v_case.id;
end;
$$;

-- Moves a case to another step, or closes it with an outcome. With the
-- step it already has, only the note is added.
create or replace function public.sav_move(
  p_case_id uuid, p_step text, p_outcome text, p_note text, p_author_id uuid, p_author_name text
)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_case sav_cases;
  v_unit product_units;
  v_note text := nullif(trim(p_note), '');
  v_label text;
begin
  select * into v_case from sav_cases where id = p_case_id for update;
  if not found then raise exception 'Dossier SAV introuvable.'; end if;
  if v_case.step = 'termine' and p_step <> 'termine' then raise exception 'Ce dossier est terminé.'; end if;

  if v_case.step = p_step then
    if v_note is null then raise exception 'Écrivez une note.'; end if;
    insert into sav_events (case_id, label, note, author_id, author_name) values (p_case_id, 'Note', v_note, p_author_id, p_author_name);
    update sav_cases set updated_at = now() where id = p_case_id;
    return;
  end if;

  if p_step = 'termine' then
    select * into v_unit from product_units where id = v_case.unit_id for update;
    if p_outcome = 'rendu' and v_unit.status <> 'vendu' then
      raise exception 'Cet appareil n’est plus au client : remettez-le en stock ou au rebut.';
    elsif p_outcome in ('stock', 'rebut') and v_unit.status = 'vendu' then
      raise exception 'Cet appareil appartient au client : rendez-le ou faites d’abord un échange.';
    elsif p_outcome is null or p_outcome not in ('rendu', 'stock', 'rebut') then
      raise exception 'Indiquez ce que devient l’appareil.';
    end if;
    update sav_cases set step = 'termine', outcome = p_outcome, closed_at = now() where id = p_case_id;
    if p_outcome = 'stock' then
      update product_units set status = 'en_stock', note = 'Réparé : ' || sav_number(v_case.seq) where id = v_unit.id;
    elsif p_outcome = 'rebut' then
      update product_units set note = 'Hors d’usage : ' || sav_number(v_case.seq) where id = v_unit.id;
    end if;
    v_label := case p_outcome when 'rendu' then 'Rendu au client' when 'stock' then 'Remis en stock' else 'Mis au rebut' end;
  else
    update sav_cases set step = p_step where id = p_case_id;
    v_label := case p_step when 'recu' then 'Appareil reçu' when 'en_reparation' then 'En réparation' else 'Réparé' end;
  end if;

  insert into sav_events (case_id, label, note, author_id, author_name) values (p_case_id, v_label, v_note, p_author_id, p_author_name);
end;
$$;

-- Gives the client a machine from the stock. It takes the order and the
-- sale date of theirs, so the original warranty simply carries on.
create or replace function public.sav_exchange(
  p_case_id uuid, p_new_unit_id uuid, p_author_id uuid, p_author_name text
)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_case sav_cases;
  v_old  product_units;
  v_new  product_units;
begin
  select * into v_case from sav_cases where id = p_case_id for update;
  if not found then raise exception 'Dossier SAV introuvable.'; end if;
  if v_case.step = 'termine' then raise exception 'Ce dossier est terminé.'; end if;

  -- Always locked in the same order, so two exchanges can't block each other.
  perform 1 from product_units where id in (v_case.unit_id, p_new_unit_id) order by id for update;
  select * into v_old from product_units where id = v_case.unit_id;
  select * into v_new from product_units where id = p_new_unit_id;
  if v_old.status <> 'vendu' then raise exception 'Cet appareil n’est plus au client.'; end if;
  if v_new.id is null or v_new.status <> 'en_stock' then raise exception 'L’appareil de remplacement n’est plus en stock.'; end if;
  if v_new.sku <> v_old.sku then raise exception 'L’appareil de remplacement doit être du même modèle.'; end if;

  update product_units
     set status = 'hors_vente', order_id = null, sold_at = null,
         note = 'En réparation : ' || sav_number(v_case.seq) || ', remplacé par ' || v_new.serial_number
   where id = v_old.id;
  update product_units
     set status = 'vendu', order_id = v_old.order_id, sold_at = v_old.sold_at,
         note = 'Remplace ' || v_old.serial_number || ' (' || sav_number(v_case.seq) || ')'
   where id = v_new.id;
  update sav_cases set replacement_unit_id = v_new.id where id = p_case_id;

  insert into sav_events (case_id, label, note, author_id, author_name)
  values (p_case_id, 'Échangé contre ' || v_new.serial_number, null, p_author_id, p_author_name);
end;
$$;

revoke all on function public.sav_open(uuid, text, text, text, date, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.sav_move(uuid, text, text, text, uuid, text) from public, anon, authenticated;
revoke all on function public.sav_exchange(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.sav_open(uuid, text, text, text, date, uuid, uuid, text) to service_role;
grant execute on function public.sav_move(uuid, text, text, text, uuid, text) to service_role;
grant execute on function public.sav_exchange(uuid, uuid, uuid, text) to service_role;

notify pgrst, 'reload schema';
