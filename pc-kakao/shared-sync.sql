-- Additive upgrade. Existing message text and marks are preserved.
create sequence lm_private.kakao_message_revision;
alter table public.lm_kakao_shared_messages add column revision bigint not null default 0;
create index kakao_message_revision on public.lm_kakao_shared_messages(revision,id);
create function lm_private.kakao_message_revision_stamp() returns trigger language plpgsql security definer set search_path='' as $$
begin
 -- Assign revisions in commit order, including concurrent uploads from multiple PCs.
 perform pg_advisory_xact_lock(17831,142);
 new.revision:=nextval('lm_private.kakao_message_revision');
 return new;
end $$;
revoke all on function lm_private.kakao_message_revision_stamp() from public,anon,authenticated;
create trigger kakao_message_revision before insert or update on public.lm_kakao_shared_messages for each row execute function lm_private.kakao_message_revision_stamp();
create table public.lm_kakao_shared_memos(
 message_id text primary key references public.lm_kakao_shared_messages(id),
 memo text not null check(char_length(memo)<=160)
);
alter table public.lm_kakao_shared_memos enable row level security;
revoke all on public.lm_kakao_shared_memos from public,anon,authenticated;
grant select,insert,update on public.lm_kakao_shared_memos to authenticated;
grant all on public.lm_kakao_shared_memos to service_role;
create policy kakao_memo_staff_read on public.lm_kakao_shared_memos for select to authenticated using((select lm_private.is_staff()));
create policy kakao_memo_staff_insert on public.lm_kakao_shared_memos for insert to authenticated with check((select lm_private.is_staff()));
create policy kakao_memo_staff_update on public.lm_kakao_shared_memos for update to authenticated using((select lm_private.is_staff())) with check((select lm_private.is_staff()));
