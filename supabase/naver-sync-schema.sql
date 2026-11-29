create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;
create table public.lm_naver_sync_control (
 id integer primary key check (id=1),
 worker_secret text not null default (gen_random_uuid()::text||gen_random_uuid()::text),
 lease_until timestamptz not null default '-infinity',
 last_run_at timestamptz,
 last_success_at timestamptz,
 last_error text,
 last_sent integer not null default 0
);
insert into public.lm_naver_sync_control(id) values(1);
create table public.lm_naver_synced (
 calendar_id text not null,
 schedule_id text not null,
 fingerprint text not null,
 uid text not null,
 synced_at timestamptz not null default now(),
 primary key(calendar_id,schedule_id)
);
alter table public.lm_naver_sync_control enable row level security;
alter table public.lm_naver_synced enable row level security;
revoke all on public.lm_naver_sync_control,public.lm_naver_synced from public,anon,authenticated;
grant all on public.lm_naver_sync_control,public.lm_naver_synced to service_role;
create function public.lm_naver_sync_claim() returns boolean language sql set search_path='' as $$
 with claimed as (update public.lm_naver_sync_control set lease_until=now()+interval '120 seconds',last_run_at=now() where id=1 and lease_until<now() returning id) select exists(select 1 from claimed);
$$;
create function public.lm_naver_sync_snapshot() returns jsonb language sql set search_path='' as $$
 select coalesce(jsonb_agg(s),'[]'::jsonb)
 from public.lm_cloud_workspace w cross join lateral jsonb_array_elements(w.data->'schedules') s
 where w.id=1 and coalesce(s->>'kind','')<>'todo'
 and coalesce(s->>'source','')<>'naver-ics'
 and s->>'date'>=(now() at time zone 'Asia/Seoul')::date::text
 and s->>'date'<=((now() at time zone 'Asia/Seoul')::date+366)::text
 and coalesce(trim(s->>'content'),'') not in ('','업무 일정')
 and (s->>'allDay'='true' or coalesce(s->>'time','') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
$$;
revoke all on function public.lm_naver_sync_claim(),public.lm_naver_sync_snapshot() from public,anon,authenticated;
grant execute on function public.lm_naver_sync_claim(),public.lm_naver_sync_snapshot() to service_role;
