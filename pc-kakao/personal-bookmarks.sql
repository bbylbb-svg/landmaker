-- Personal bookmarks follow auth.uid(), never a staff name supplied by the client.
create table public.lm_kakao_shared_bookmarks(
 user_id uuid not null default auth.uid() references auth.users(id),
 message_id text not null references public.lm_kakao_shared_messages(id),
 enabled boolean not null,
 primary key(user_id,message_id)
);
alter table public.lm_kakao_shared_bookmarks enable row level security;
revoke all on public.lm_kakao_shared_bookmarks from public,anon,authenticated;
grant select,insert,update on public.lm_kakao_shared_bookmarks to authenticated;
grant all on public.lm_kakao_shared_bookmarks to service_role;
create policy kakao_own_bookmark_read on public.lm_kakao_shared_bookmarks for select to authenticated using(user_id=(select auth.uid()) and (select lm_private.is_staff()));
create policy kakao_own_bookmark_insert on public.lm_kakao_shared_bookmarks for insert to authenticated with check(user_id=(select auth.uid()) and (select lm_private.is_staff()));
create policy kakao_own_bookmark_update on public.lm_kakao_shared_bookmarks for update to authenticated using(user_id=(select auth.uid()) and (select lm_private.is_staff())) with check(user_id=(select auth.uid()) and (select lm_private.is_staff()));
-- The previous UI allowed only 이보배 to create bookmarks. Preserve those under her real account.
insert into public.lm_kakao_shared_bookmarks(user_id,message_id,enabled)
select s.auth_user_id,m.message_id,m.enabled from public.lm_kakao_shared_marks m cross join public.lm_staff s where m.kind='bookmark' and s.name='이보배' and s.auth_user_id is not null on conflict do nothing;
-- Old clients cannot read or write staff-wide bookmarks after the upgrade.
alter policy kakao_staff_read_marks on public.lm_kakao_shared_marks using(kind='checked' and (select lm_private.is_staff()));
alter policy kakao_bobae_insert on public.lm_kakao_shared_marks with check(kind='checked' and exists(select 1 from public.lm_staff where auth_user_id=(select auth.uid()) and name='이보배'));
alter policy kakao_bobae_update on public.lm_kakao_shared_marks using(kind='checked' and exists(select 1 from public.lm_staff where auth_user_id=(select auth.uid()) and name='이보배')) with check(kind='checked' and exists(select 1 from public.lm_staff where auth_user_id=(select auth.uid()) and name='이보배'));
