-- ============================================================
-- INOCASA / Thermomix Tunisie — réclamations (complaints)
-- Run this AFTER 0031_warranty.sql.
-- ============================================================

-- A complaint is filed by a client from their account, or by an advisor
-- for one of their sales; the admin handles it. Each has a number
-- (REC-00001), a category, a status and a thread of messages. A message
-- from the admin can be an internal note, never shown to the filer.
-- Service-role only: every read and write goes through server code that
-- checks who is asking (lib/reclamations.ts).

create table if not exists public.complaints (
  id           uuid primary key default gen_random_uuid(),
  seq          bigint generated always as identity unique,
  filed_by     text not null check (filed_by in ('client', 'conseiller', 'admin')),
  -- The client's account, when the client filed it (or it concerns them).
  user_id      uuid references auth.users(id) on delete set null,
  -- The advisor who filed it.
  advisor_id   uuid references public.advisors(user_id) on delete set null,
  order_id     uuid references public.orders(id) on delete set null,
  -- The machine concerned, by serial, when there is one.
  unit_id      uuid references public.product_units(id) on delete set null,
  client_name  text not null,
  telephone    text,
  category     text not null check (category in ('panne', 'produit', 'livraison', 'facturation', 'service', 'autre')),
  subject      text not null check (length(trim(subject)) between 3 and 150),
  status       text not null default 'nouvelle' check (status in ('nouvelle', 'en_cours', 'resolue', 'rejetee')),
  resolved_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists complaints_status_idx on public.complaints (status, created_at desc);
create index if not exists complaints_user_idx on public.complaints (user_id);
create index if not exists complaints_advisor_idx on public.complaints (advisor_id);
create index if not exists complaints_order_idx on public.complaints (order_id);

alter table public.complaints enable row level security;
-- Intentionally no policies — service-role only.

create table if not exists public.complaint_messages (
  id           uuid primary key default gen_random_uuid(),
  complaint_id uuid not null references public.complaints(id) on delete cascade,
  author_kind  text not null check (author_kind in ('client', 'conseiller', 'admin')),
  author_id    uuid references auth.users(id) on delete set null,
  body         text not null check (length(trim(body)) between 1 and 4000),
  -- Admin only: a note for the team, hidden from the client and advisor.
  internal     boolean not null default false,
  created_at   timestamptz not null default now(),
  check (not internal or author_kind = 'admin')
);

create index if not exists complaint_messages_complaint_idx on public.complaint_messages (complaint_id, created_at);

alter table public.complaint_messages enable row level security;
-- Intentionally no policies — service-role only.

drop trigger if exists complaints_set_updated_at on public.complaints;
create trigger complaints_set_updated_at
  before update on public.complaints
  for each row execute function public.set_updated_at();

notify pgrst, 'reload schema';
