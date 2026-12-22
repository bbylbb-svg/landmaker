create or replace function lm_mybox_private.archive_tick() returns integer language plpgsql security invoker set search_path='' as $$
declare item record; sent integer:=0;
begin
 for item in select c.table_name,x.job_token from public.lm_archive_catalog c cross join lm_mybox_private.control x where x.id=1 and
 (c.blob_key is null or (c.version<>c.blob_version and (c.table_name<>'lm_kakao_shared_messages' or timezone('Asia/Seoul',c.blob_updated_at)::date<timezone('Asia/Seoul',now())::date))) loop
  perform net.http_post(url:='https://borshzgpwtuukryiotia.supabase.co/functions/v1/landmaker-storage',body:=jsonb_build_object('action','archiveBuild','table',item.table_name),headers:=jsonb_build_object('Content-Type','application/json','x-job-token',item.job_token),timeout_milliseconds:=120000);sent:=sent+1;
 end loop;return sent;
end $$;
revoke all on function lm_mybox_private.archive_tick() from public,anon,authenticated;
select cron.schedule('landmaker-mybox-archives','*/15 * * * *','select lm_mybox_private.archive_tick();');
