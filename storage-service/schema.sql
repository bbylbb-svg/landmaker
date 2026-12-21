begin;
create table if not exists public.lm_storage_control(id int primary key check(id=1), state jsonb not null default '{}',directory jsonb);
alter table public.lm_storage_control enable row level security;
revoke all on public.lm_storage_control from public,anon,authenticated;
grant select,insert,update on public.lm_storage_control to service_role;
insert into public.lm_storage_control(id) values(1) on conflict do nothing;
create or replace function public.lm_storage_business_backup() returns jsonb language sql security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(b)),'[]'::jsonb) from lm_mybox_private.business_backup b;
$$;
revoke all on function public.lm_storage_business_backup() from public,anon,authenticated;
grant execute on function public.lm_storage_business_backup() to service_role;
commit;
