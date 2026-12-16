-- No test messages or changes are retained: this entire transaction rolls back.
begin;
set local request.jwt.claim.sub='720d2c80-1ef1-4d7f-a015-e8862c85ad0c';
set local role authenticated;
insert into public.lm_kakao_shared_messages(id,message) values(repeat('a',64),'{"text":"transactional sync test","room":"test"}') on conflict do nothing;
insert into public.lm_kakao_shared_bookmarks(message_id,enabled) values(repeat('a',64),true) on conflict(user_id,message_id) do update set enabled=true;
insert into public.lm_kakao_shared_marks(message_id,kind,enabled) values(repeat('a',64),'checked',true) on conflict(message_id,kind) do update set enabled=true;
insert into public.lm_kakao_shared_memos(message_id,memo) values(repeat('a',64),'sync test') on conflict(message_id) do update set memo=excluded.memo;
do $$begin
 if not exists(select 1 from public.lm_kakao_shared_messages where id=repeat('a',64) and revision>0) then raise exception 'revision missing';end if;
 if exists(select 1 from public.lm_kakao_shared_marks where kind='bookmark') then raise exception 'legacy bookmarks exposed';end if;
end$$;
reset role;
set local request.jwt.claim.sub='9794449c-0b4f-40ce-a698-ecbb90a8626a';
set local role authenticated;
do $$declare n int;begin
 if exists(select 1 from public.lm_kakao_shared_bookmarks where user_id='720d2c80-1ef1-4d7f-a015-e8862c85ad0c') then raise exception 'other bookmarks visible';end if;
 update public.lm_kakao_shared_bookmarks set enabled=false where user_id='720d2c80-1ef1-4d7f-a015-e8862c85ad0c';get diagnostics n=row_count;if n<>0 then raise exception 'other bookmark writable';end if;
 if not exists(select 1 from public.lm_kakao_shared_memos where message_id=repeat('a',64) and memo='sync test') then raise exception 'shared memo missing';end if;
 if not exists(select 1 from public.lm_kakao_shared_marks where message_id=repeat('a',64) and enabled) then raise exception 'shared checked missing';end if;
 begin
 insert into public.lm_kakao_shared_bookmarks(user_id,message_id,enabled) values('720d2c80-1ef1-4d7f-a015-e8862c85ad0c',repeat('b',64),true);
 raise exception 'forged owner accepted';exception when insufficient_privilege then null;end;
 update public.lm_kakao_shared_marks set enabled=false where message_id=repeat('a',64);get diagnostics n=row_count;if n<>0 then raise exception 'non-admin check writable';end if;
end$$;
insert into public.lm_kakao_shared_bookmarks(message_id,enabled) values(repeat('a',64),true) on conflict(user_id,message_id) do update set enabled=true;
do $$begin if (select count(*) from public.lm_kakao_shared_bookmarks where message_id=repeat('a',64))<>1 then raise exception 'personal bookmark isolation failed';end if;end$$;
reset role;
set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
set local role authenticated;
do $$begin
 if exists(select 1 from public.lm_kakao_shared_bookmarks) or exists(select 1 from public.lm_kakao_shared_memos) or exists(select 1 from public.lm_kakao_shared_messages) then raise exception 'outsider read allowed';end if;
end$$;
reset role;
rollback;
select 'PASS: revision, shared checked/memo, personal bookmark read/write isolation, forged owner and outsider rejection; rolled back' as result;
