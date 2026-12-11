-- Heavy matching runs inside the scheduler, avoiding the REST API's 8 second timeout.
create or replace function lm_mybox_private.tick() returns bigint language plpgsql security invoker set search_path='' as $$
declare result bigint;c lm_mybox_private.control;
begin
 select * into c from lm_mybox_private.control where id=1 for update skip locked;
 if not found or c.next_run>now() or c.lease_until>now() then return null;end if;
 if c.state->>'finalize'='true' then
  perform public.lm_mybox_match();
  update public.lm_mybox_status set status='ready',error=null,counts=jsonb_build_object('files',c.state->'counts','folders',c.state->'folders'),last_success=now(),updated_at=now() where id=1;
  update lm_mybox_private.control set state='{}',lease=null,lease_until=null,next_run=now()+interval '15 minutes' where id=1;
  return -1;
 end if;
 select net.http_post(url:='https://borshzgpwtuukryiotia.supabase.co/functions/v1/landmaker-mybox',body:='{"action":"job"}'::jsonb,headers:=jsonb_build_object('Content-Type','application/json','x-job-token',c.job_token),timeout_milliseconds:=60000) into result;
 return result;
end $$;
revoke all on function lm_mybox_private.tick() from public,anon,authenticated;
