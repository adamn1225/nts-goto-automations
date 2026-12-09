-- App operator access is separate from GoTo broker accounts and GoTo admin roles.
begin;
create table public.app_operators (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  role text not null check (role in ('administrator','viewer')),
  enabled boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.app_operators enable row level security;
revoke all on table public.app_operators from anon, authenticated;
grant select (user_id,display_name,role,enabled) on public.app_operators to authenticated;
create policy "Read own enabled operator access" on public.app_operators
  for select to authenticated using ((select auth.uid())=user_id and enabled=true);
-- No authenticated insert/update/delete policy. Operators cannot self-promote.
comment on table public.app_operators is 'Application operators; not a mirror of GoTo accounts. Managed through an authorized dashboard/SQL administrator.';
commit;
