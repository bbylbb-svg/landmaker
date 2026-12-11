create table public.lm_mybox_addresses(property_key text references public.lm_mybox_properties(property_key),dong text not null,lot text not null,primary key(property_key,dong,lot));create index lm_mybox_address_lookup on public.lm_mybox_addresses(dong,lot);alter table public.lm_mybox_addresses enable row level security;revoke all on public.lm_mybox_addresses from anon,authenticated;grant select on public.lm_mybox_addresses to authenticated;grant all on public.lm_mybox_addresses to service_role;create policy mybox_addresses_staff on public.lm_mybox_addresses for select to authenticated using((select public.lm_mybox_staff()));
create or replace function public.lm_mybox_match() returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 insert into public.lm_mybox_properties(property_key,source,title,dong,lot,land,building,sale,deposit,rent,kind,floor)
 select 'access:'||r.id,'Access',concat(d->>'지역',' ',d->>'번지','-',d->>'호'),regexp_replace(d->>'지역','^0',''),concat(case when d->>'산' in ('산','1','true') then '산' else '' end,d->>'번지',case when coalesce(d->>'호','') not in ('','0') then '-'||(d->>'호') else '' end),public.lm_mybox_number(d->>'대지평'),public.lm_mybox_number(d->>'건평'),public.lm_mybox_number(d->>'매매가'),public.lm_mybox_number(d->>'보증금'),public.lm_mybox_number(d->>'임대료'),d->>'물건종류',null
 from public.lm_import_rows r left join public.lm_access_property_edits e on e.source_id=r.id cross join lateral (select coalesce(e.edited_data,r.original_data) d) x
 where r.source_table in ('기본자료','기본자료1') and coalesce(d->>'__lm_deleted','false')<>'true'
 on conflict(property_key) do update set title=excluded.title,dong=excluded.dong,lot=excluded.lot,land=excluded.land,building=excluded.building,sale=excluded.sale,deposit=excluded.deposit,rent=excluded.rent,kind=excluded.kind;
 insert into public.lm_mybox_properties(property_key,source,title,dong,lot,land,building,sale,deposit,rent,kind,floor)
 select 'new:'||id,'신규',concat(d->>'지역',' ',d->>'번지','-',d->>'호'),regexp_replace(d->>'지역','^0',''),concat(case when d->>'산' in ('산','1','true') then '산' else '' end,d->>'번지',case when coalesce(d->>'호','') not in ('','0') then '-'||(d->>'호') else '' end),public.lm_mybox_number(d->>'대지평'),public.lm_mybox_number(d->>'건평'),public.lm_mybox_number(d->>'매매가'),public.lm_mybox_number(d->>'보증금'),public.lm_mybox_number(d->>'임대료'),d->>'물건종류',null
 from public.lm_new_properties cross join lateral(select original_data d)x where coalesce(d->>'__lm_deleted','false')<>'true'
 on conflict(property_key) do update set title=excluded.title,dong=excluded.dong,lot=excluded.lot,land=excluded.land,building=excluded.building,sale=excluded.sale,deposit=excluded.deposit,rent=excluded.rent,kind=excluded.kind;
 insert into public.lm_mybox_properties(property_key,source,title,dong,lot,land,building,sale,deposit,rent,kind,floor)
 select 'workspace:'||(p->>'id'),'랜드메이커',coalesce(p->>'title',concat(p->>'dong',' ',p->>'main')),p->>'dong',concat(case when p->>'san'='true' then '산' else '' end,p->>'main',case when coalesce(p->>'sub','') not in ('','0') then '-'||(p->>'sub') else '' end),public.lm_mybox_number(p->>'sqm')/3.305785,public.lm_mybox_number(p->>'levelSqm')/3.305785,public.lm_mybox_number(p->>'salePrice'),public.lm_mybox_number(p->>'deposit'),public.lm_mybox_number(p->>'rent'),p->>'propertyKind',p->>'levelName'
 from public.lm_cloud_workspace w cross join lateral jsonb_array_elements(w.data->'properties')p where w.id=1
 on conflict(property_key) do update set title=excluded.title,dong=excluded.dong,lot=excluded.lot,land=excluded.land,building=excluded.building,sale=excluded.sale,deposit=excluded.deposit,rent=excluded.rent,kind=excluded.kind,floor=excluded.floor;
 delete from public.lm_mybox_candidates;
 delete from public.lm_mybox_addresses;
 insert into public.lm_mybox_addresses select property_key,dong,lot from public.lm_mybox_properties where dong is not null and lot is not null on conflict do nothing;
 insert into public.lm_mybox_addresses select 'workspace:'||(p->>'id'),a->>'dong',concat(case when a->>'san'='true' then '산' else '' end,a->>'main',case when coalesce(a->>'sub','') not in ('','0') then '-'||(a->>'sub') else '' end) from public.lm_cloud_workspace w cross join lateral jsonb_array_elements(w.data->'properties')p cross join lateral jsonb_array_elements(coalesce(p->'parcels','[]'))a where w.id=1 and a->>'dong' is not null and coalesce(a->>'main','')<>'' on conflict do nothing;
 insert into public.lm_mybox_candidates(resource_id,property_key,compatible,reason)
 select f.resource_id,p.property_key,
 coalesce(case when f.root=2 then true else
 ((f.parsed->>'land' is not null and p.land is not null and abs((f.parsed->>'land')::numeric-p.land)<=greatest(1,p.land*0.01)) or (f.parsed->>'building' is not null and p.building is not null and abs((f.parsed->>'building')::numeric-p.building)<=greatest(1,p.building*0.01)))
 and (f.parsed->>'land' is null or p.land is null or abs((f.parsed->>'land')::numeric-p.land)<=greatest(1,p.land*0.01))
 and (f.parsed->>'building' is null or p.building is null or abs((f.parsed->>'building')::numeric-p.building)<=greatest(1,p.building*0.01))
 and ((f.root=0 and p.sale>0)or(f.root=1 and (p.deposit>0 or p.rent>0)))
 and (coalesce(p.kind,'')='' or jsonb_array_length(coalesce(f.parsed->'type','[]'))=0 or exists(select 1 from jsonb_array_elements_text(f.parsed->'type') t where p.kind like '%'||t||'%'))
 and (f.parsed->>'floor' is null or coalesce(p.floor,'')='' or p.floor like '%'||(f.parsed->>'floor')||'%') end,false),
 '동·번지 일치; 면적·거래·용도·층 비교. 동일 주소의 복수 후보는 확인 필요'
 from public.lm_mybox_files f join public.lm_mybox_addresses a on a.dong=f.parsed->>'dong' and a.lot=f.parsed->>'lot' join public.lm_mybox_properties p on p.property_key=a.property_key where not f.missing;
 delete from public.lm_mybox_links where decision='auto';
 insert into public.lm_mybox_links(resource_id,property_key,decision)
 select c.resource_id,c.property_key,'auto' from public.lm_mybox_candidates c where c.compatible and not exists(select 1 from public.lm_mybox_links l where l.resource_id=c.resource_id and l.decision in ('manual','rejected')) and (select count(*) from public.lm_mybox_candidates c2 where c2.resource_id=c.resource_id and c2.compatible)=1
 on conflict do nothing;
 return jsonb_build_object('auto',(select count(*) from public.lm_mybox_links where decision='auto'),'candidates',(select count(*) from public.lm_mybox_candidates));
end $$;
