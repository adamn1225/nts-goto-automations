begin;
alter table public.app_operators add column if not exists invited_at timestamptz;
alter table public.app_operators add column if not exists password_set_at timestamptz;
grant select(invited_at,password_set_at) on public.app_operators to authenticated;
comment on column public.app_operators.invited_at is 'Application invitation creation time. Pending operators must finish password setup before application sign-in.';
comment on column public.app_operators.password_set_at is 'First completed invitation/password setup in this application; null for pre-invitation legacy accounts.';
commit;
