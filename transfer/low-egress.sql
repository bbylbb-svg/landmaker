-- Additive; existing workspace data, RLS and write APIs remain unchanged.
create table lm_private.workspace_transfer_log(version bigint primary key,patch jsonb not null);
alter table lm_private.workspace_transfer_log enable row level security;
revoke all on lm_private.workspace_transfer_log from public,anon,authenticated;
create function lm_private.workspace_transfer_stamp() returns trigger language plpgsql security definer set search_path='' as $$
declare k text; a jsonb; b jsonb; am jsonb; bm jsonb; patch jsonb='[]'; ups jsonb; removed jsonb; item jsonb; ordering jsonb;
begin
 if new.version=old.version then return new;end if;
 for k in select key from jsonb_each(old.data||new.data) loop
  a=old.data->k;b=new.data->k;if a is not distinct from b then continue;end if;
  if jsonb_typeof(a)='array' and jsonb_typeof(b)='array' and not exists(select 1 from jsonb_array_elements(a||b) x where jsonb_typeof(x)<>'object' or x->>'id' is null) and (select count(*)=count(distinct x->>'id') from jsonb_array_elements(a) x) and (select count(*)=count(distinct x->>'id') from jsonb_array_elements(b) x) then
   select coalesce(jsonb_object_agg(x->>'id',x),'{}') into am from jsonb_array_elements(a) x;
   select coalesce(jsonb_object_agg(x->>'id',x),'{}') into bm from jsonb_array_elements(b) x;
   select coalesce(jsonb_agg(value),'[]') into ups from jsonb_each(bm) where am->key is distinct from value;
   select coalesce(jsonb_agg(key),'[]') into removed from jsonb_each(am) where not bm?key;
   item=jsonb_build_object('kind','rows','key',k,'upserts',ups,'remove',removed);
   if (select jsonb_agg(x->'id') from jsonb_array_elements(a) x) is distinct from (select jsonb_agg(x->'id') from jsonb_array_elements(b) x) then
    select coalesce(jsonb_agg(x->'id'),'[]') into ordering from jsonb_array_elements(b) x;item=item||jsonb_build_object('order',ordering);
   end if;
  else item=jsonb_build_object('kind','set','key',k,'present',new.data?k,'value',b);end if;
  patch=patch||jsonb_build_array(item);
 end loop;
 insert into lm_private.workspace_transfer_log values(new.version,patch);
 delete from lm_private.workspace_transfer_log where version<new.version-500;
 return new;
end $$;
revoke all on function lm_private.workspace_transfer_stamp() from public,anon,authenticated;
create trigger workspace_transfer_stamp after update on public.lm_cloud_workspace for each row execute function lm_private.workspace_transfer_stamp();
create function public.lm_cloud_delta(p_version bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare w public.lm_cloud_workspace; n bigint; patches jsonb;
begin
 if auth.uid() is null or not (select lm_private.is_staff()) then raise exception 'not authorized' using errcode='42501';end if;
 select * into w from public.lm_cloud_workspace where id=1;
 if p_version=w.version then return jsonb_build_object('version',w.version,'unchanged',true);end if;
 select count(*),coalesce(jsonb_agg(jsonb_build_object('version',version,'patch',patch) order by version),'[]') into n,patches from lm_private.workspace_transfer_log where version>p_version and version<=w.version;
 if p_version>=0 and n=w.version-p_version and n<=100 then return jsonb_build_object('version',w.version,'baseVersion',p_version,'patches',patches);end if;
 return jsonb_build_object('version',w.version,'data',w.data);
end $$;
revoke all on function public.lm_cloud_delta(bigint) from public,anon;
grant execute on function public.lm_cloud_delta(bigint) to authenticated;
create function public.lm_transfer_state() returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; hashes jsonb='{}'; t text; h text;
begin
 if auth.uid() is null or not (select lm_private.is_staff()) then raise exception 'not authorized' using errcode='42501';end if;
 select jsonb_build_object('files',md5(coalesce(string_agg(md5((to_jsonb(f)-'seen_run'-'updated_at')::text),'' order by resource_id),''))) into result from public.lm_mybox_files f where not missing;
 select result||jsonb_build_object('links',md5(coalesce(string_agg(md5((to_jsonb(l)-'updated_at'-'version'-'updated_by')::text),'' order by resource_id,property_key),''))) into result from public.lm_mybox_links l;
 foreach t in array array['lm_access_customer_profiles','lm_access_property_edits','lm_onenote_customer_profiles','lm_onenote_edits','lm_access_customer_consultations','lm_new_properties'] loop
  execute format('select md5(coalesce(string_agg(md5(to_jsonb(x)::text),'''' order by md5(to_jsonb(x)::text)),'''')) from public.%I x',t) into h;
  hashes=hashes||jsonb_build_object(t,h);
 end loop;
 return result||jsonb_build_object('archives',hashes);
end $$;
revoke all on function public.lm_transfer_state() from public,anon;
grant execute on function public.lm_transfer_state() to authenticated;
