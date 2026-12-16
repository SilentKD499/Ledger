-- Shared ledger row: one row for the whole shop.
-- Safe to re-run: it never deletes the ledger data or removes admins.
create table if not exists public.ledger_state (
  id          text primary key default 'main',
  data        jsonb not null default '{}'::jsonb,
  version     bigint not null default 0,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id)
);

create index if not exists ledger_state_updated_by_idx on public.ledger_state (updated_by);

insert into public.ledger_state (id, data, version)
values ('main', '{}'::jsonb, 0)
on conflict (id) do nothing;

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

alter table public.ledger_state enable row level security;
alter table public.admins       enable row level security;

drop policy if exists "admin read"   on public.ledger_state;
drop policy if exists "admin insert" on public.ledger_state;
drop policy if exists "admin update" on public.ledger_state;
drop policy if exists "self check"   on public.admins;

-- Only signed-in admins can read or write the ledger.
create policy "admin read" on public.ledger_state for select to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())));
create policy "admin insert" on public.ledger_state for insert to authenticated
  with check (exists (select 1 from public.admins a where a.user_id = (select auth.uid())));
create policy "admin update" on public.ledger_state for update to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())))
  with check (exists (select 1 from public.admins a where a.user_id = (select auth.uid())));

create policy "self check" on public.admins for select to authenticated
  using (user_id = (select auth.uid()));

-- Admin users (they must have signed in once so they exist in auth.users).
insert into public.admins (user_id)
select id from auth.users
where email in ('sammali.sd@gmail.com', 'sanu.dware@gmail.com')
on conflict do nothing;
