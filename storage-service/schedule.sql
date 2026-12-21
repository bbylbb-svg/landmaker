-- The existing server-only job token never leaves the database/Edge Function.
create or replace function lm_mybox_private.storage_tick(p_action text) returns bigint language plpgsql security invoker set search_path='' as $$
declare result bigint;
begin
 if p_action not in ('migrate','backup') then raise exception 'invalid action';end if;
 if p_action='migrate' and coalesce((select (state->>'complete')::boolean from public.lm_storage_control where id=1),false) then return null;end if;
 select net.http_post(url:='https://borshzgpwtuukryiotia.supabase.co/functions/v1/landmaker-storage',body:=jsonb_build_object('action',p_action),headers:=jsonb_build_object('Content-Type','application/json','x-job-token',job_token),timeout_milliseconds:=120000) into result from lm_mybox_private.control where id=1;
 return result;
end $$;
revoke all on function lm_mybox_private.storage_tick(text) from public,anon,authenticated;
select cron.schedule('landmaker-storage-migrate','*/2 * * * *',$q$select lm_mybox_private.storage_tick('migrate');$q$);
select cron.schedule('landmaker-mybox-backup','0 18 * * *',$q$select lm_mybox_private.storage_tick('backup');$q$);
