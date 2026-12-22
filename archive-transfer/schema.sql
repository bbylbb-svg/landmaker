begin;
create table if not exists public.lm_archive_catalog(
 table_name text primary key check(table_name in ('lm_import_rows','lm_onenote_pages','lm_kakao_shared_messages')),
 version bigint not null default 1,blob_version bigint,blob_key text,sha256 text,bytes bigint,raw_bytes bigint,row_count bigint,cursor bigint not null default 0,blob_updated_at timestamptz
);
alter table public.lm_archive_catalog enable row level security;
revoke all on public.lm_archive_catalog from public,anon,authenticated;
grant select on public.lm_archive_catalog to authenticated;
grant all on public.lm_archive_catalog to service_role;
create policy archive_staff on public.lm_archive_catalog for select to authenticated using ((select public.lm_mybox_staff()));
insert into public.lm_archive_catalog(table_name) values('lm_import_rows'),('lm_onenote_pages'),('lm_kakao_shared_messages') on conflict do nothing;
create or replace function lm_private.archive_source_changed() returns trigger language plpgsql security definer set search_path='' as $$
begin update public.lm_archive_catalog set version=version+1 where table_name=TG_TABLE_NAME;return null;end $$;
revoke all on function lm_private.archive_source_changed() from public,anon,authenticated;
create trigger lm_archive_version after insert or update or delete or truncate on public.lm_import_rows for each statement execute function lm_private.archive_source_changed();
create trigger lm_archive_version after insert or update or delete or truncate on public.lm_onenote_pages for each statement execute function lm_private.archive_source_changed();
create trigger lm_archive_version after insert or update or delete or truncate on public.lm_kakao_shared_messages for each statement execute function lm_private.archive_source_changed();
commit;
-- Server export reads only; no additional client write or anonymous permission.
grant select on public.lm_onenote_pages,public.lm_kakao_shared_messages to service_role;
