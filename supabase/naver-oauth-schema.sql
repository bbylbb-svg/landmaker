create table public.lm_naver_oauth_states (
 state_hash text primary key,
 launch_hash text unique,
 staff_user_id uuid not null references auth.users(id),
 expires_at timestamptz not null
);
create index lm_naver_oauth_states_expiry on public.lm_naver_oauth_states(expires_at);
create table public.lm_naver_connections (
 id integer primary key check (id=1),
 staff_user_id uuid not null references auth.users(id),
 token_ciphertext text not null,
 expires_at timestamptz not null,
 connected_at timestamptz not null default now(),
 calendar_id text,
 enabled boolean not null default false
);
alter table public.lm_naver_oauth_states enable row level security;
alter table public.lm_naver_connections enable row level security;
revoke all on public.lm_naver_oauth_states, public.lm_naver_connections from public, anon, authenticated;
grant all on public.lm_naver_oauth_states, public.lm_naver_connections to service_role;
