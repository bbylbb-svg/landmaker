const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{webcrypto}=require('node:crypto');
const {JSDOM}=require('jsdom'),{IDBFactory}=require('fake-indexeddb');
const code=fs.readFileSync('pc-kakao/archive.js','utf8');
const flush=()=>new Promise(r=>setTimeout(r,25));
async function device(user,server){
 const w=new JSDOM('<main></main>',{url:'https://landmaker.test',runScripts:'outside-only',pretendToBeVisual:true}).window;
 Object.assign(w,{indexedDB:new IDBFactory(),TextEncoder,TextDecoder});Object.defineProperty(w,'crypto',{value:webcrypto});
 const timers=[];w.setInterval=(fn,ms)=>{timers.push({fn,ms});return timers.length};w.clearInterval=()=>{};
 const calls={full:0,changes:0};
 const cloud={async list(table,order,onPage){
  if(table==='messages'){calls.full++;const data=[...(server.snapshot||server.messages).values()];if(server.snapshot)Object.defineProperty(data,'snapshotCursor',{value:String(server.snapshotCursor)});if(server.deferFull)await server.deferFull;onPage?.(data);return data;}
  if(table==='marks')return [...server.marks.values()];
  if(table==='memos')return [...server.memos.values()];
  if(table==='bookmarks')return [...(server.bookmarks.get(user)||new Map()).values()];
  throw Error('unknown table');
 },async changes(after){calls.changes++;const rows=[...server.messages.values()].filter(x=>x.revision>Number(after));return {rows,cursor:String(Math.max(Number(after),...rows.map(x=>x.revision)))};},async write(table,rows,merge){
  if(table==='messages'&&server.failMessages)throw Error('offline');
  for(const row of rows){if(table==='marks'){assert.equal(user,'이보배');server.marks.set(row.message_id+row.kind,{...row});}
   else if(table==='bookmarks'){if(!server.bookmarks.has(user))server.bookmarks.set(user,new Map());const map=server.bookmarks.get(user);if(merge||!map.has(row.message_id))map.set(row.message_id,{...row});}
   else if(table==='memos'){if(server.failMemo)throw Error('offline');if(merge||!server.memos.has(row.message_id))server.memos.set(row.message_id,{...row});}
   else if(table==='messages'&&!server.messages.has(row.id))server.messages.set(row.id,{...row,revision:++server.revision});}
 }};
 w.eval(code);const host=w.document.querySelector('main');await w.LMKakaoArchive.view(host,user,null,cloud);await flush();
 return {w,host,calls,async tick(ms){await Promise.all(timers.filter(x=>x.ms===ms).map(x=>x.fn()));await flush();},close(){w.close();}};
}
function server(){const s={messages:new Map(),marks:new Map(),memos:new Map(),bookmarks:new Map(),revision:0};for(const [id,text]of[['one','새 물건'],['photo','사진']])s.messages.set(id,{id,revision:0,message:{room:'업무방',date:'2026-12-16',time:'오전 9:00',author:'직원',text}});return s;}
test('separate PCs share checks and photos while each account sees only its own bookmarks',async()=>{
 const s=server(),a=await device('이보배',s),b=await device('이보배',s),c=await device('윤혜성',s);
 try{
  a.host.querySelector('[data-kakao-mark="one"]').click();await flush();await b.tick(30000);await c.tick(30000);
  assert.match(b.host.querySelector('[data-kakao-bookmark-label]').textContent,/1개/);
  assert.match(c.host.querySelector('[data-kakao-bookmark-label]').textContent,/대화마다/);
  assert.equal(c.host.querySelector('[data-kakao-mark="photo"]').disabled,false);
  c.host.querySelector('[data-kakao-mark="photo"]').click();await flush();await a.tick(30000);
  assert.equal(a.host.querySelector('[data-kakao-mark="photo"]').textContent,'☆ 북마크 추가');
  b.host.querySelector('[data-kakao-bookmark-clear]').click();await flush();await a.tick(30000);await c.tick(30000);
  assert.match(a.host.querySelector('[data-kakao-bookmark-label]').textContent,/대화마다/);
  assert.match(c.host.querySelector('[data-kakao-bookmark-label]').textContent,/1개/);
  a.host.querySelector('[data-kakao-checked="one"]').click();await flush();await b.tick(30000);await c.tick(30000);
  assert.equal(b.host.querySelector('[data-kakao-checked="one"]'),null);assert.equal(c.host.querySelector('[data-kakao-checked="one"]'),null);
  b.host.querySelector('[data-kakao-completed]').click();assert.equal(b.host.querySelector('[data-kakao-checked="one"]').checked,true);
  b.host.querySelector('[data-kakao-checked="one"]').click();await flush();await c.tick(30000);assert(c.host.querySelector('[data-kakao-checked="one"]'));
  const form=a.host.querySelector('[data-kakao-photo-memo="photo"]');form.elements.memo.value='공장 내부';form.dispatchEvent(new a.w.Event('submit',{bubbles:true,cancelable:true}));await flush();await c.tick(30000);
  assert.equal(c.host.querySelector('[data-kakao-photo-memo="photo"] input').value,'공장 내부');
  form.elements.memo.value='';form.dispatchEvent(new a.w.Event('submit',{bubbles:true,cancelable:true}));await flush();await c.tick(30000);
  assert.equal(c.host.querySelector('[data-kakao-photo-memo="photo"] input').value,'');
  // Initial full history is not fetched again while polling new messages.
  s.messages.set('new',{id:'new',revision:++s.revision,message:{room:'업무방',date:'2026-12-16',time:'오전 10:00',author:'직원',text:'다른 PC 새 대화'}});
  await c.tick(20000);assert(c.host.querySelector('[data-kakao-message-id="new"]'));assert.equal(c.calls.full,1);assert(c.calls.changes>0);
  // A failed memo save is shown as a failure, and a retry can be shared.
  s.failMemo=true;const cf=c.host.querySelector('[data-kakao-photo-memo="photo"]');cf.elements.memo.value='재시도 메모';cf.dispatchEvent(new c.w.Event('submit',{bubbles:true,cancelable:true}));await flush();assert.match(cf.querySelector('[role=status]').textContent,/저장 실패/);
  s.failMemo=false;cf.dispatchEvent(new c.w.Event('submit',{bubbles:true,cancelable:true}));await flush();await a.tick(30000);assert.equal(a.host.querySelector('[data-kakao-photo-memo="photo"] input').value,'재시도 메모');
 }finally{a.close();b.close();c.close();}
});
test('deployed inline archive is identical to the tested module',()=>{const html=fs.readFileSync('index.html','utf8');assert.equal(html.split('<script id="lm-kakao-archive">')[1].split('</script>')[0],code);});

test('upload on one PC reaches another even while its full history is stalled',async()=>{
 const s=server(),a=await device('이보배',s);let release;s.deferFull=new Promise(r=>release=r);const b=await device('윤혜성',s);
 try{const text='업무방 님과 카카오톡 대화\n--------------- 2026년 12월 17일 목요일 ---------------\n[이보배] [오전 10:00] 다른 PC에서도 보여야 하는 새 대화';await a.host.querySelector('[data-kakao-file]').onchange({target:{files:[{name:'KakaoTalk.txt',text:async()=>text}]}});await flush();await b.tick(20000);assert.match(b.host.querySelector('[data-kakao-results]').textContent,/다른 PC에서도 보여야/);assert.match(a.host.querySelector('[data-kakao-receipt]').textContent,/공용 저장 완료/);release();delete s.deferFull;await flush();assert.match(b.host.querySelector('[data-kakao-results]').textContent,/다른 PC에서도 보여야/);
 // Reopening uses the complete cache and delta, not another full-history scan.
 const before=a.calls.full;await a.w.LMKakaoArchive.view(a.host,'이보배',null,{
 async list(table){assert.notEqual(table,'messages');return []},async changes(){return {rows:[],cursor:String(s.revision)}},async write(){}
 });await flush();assert.equal(a.calls.full,before);assert.match(a.host.querySelector('[data-kakao-results]').textContent,/다른 PC에서도 보여야/);
 }finally{release();delete s.deferFull;await flush();a.close();b.close()}
});

test('failed upload retries without waiting for full history',async()=>{
 const s=server();let release;s.deferFull=new Promise(r=>release=r);s.failMessages=true;const a=await device('이보배',s);
 try{const text='업무방 님과 카카오톡 대화\n--------------- 2026년 12월 17일 목요일 ---------------\n[이보배] [오전 10:01] 연결 복구 후 공유할 대화';await a.host.querySelector('[data-kakao-file]').onchange({target:{files:[{name:'KakaoTalk.txt',text:async()=>text}]}});assert.match(a.host.querySelector('[data-kakao-receipt]').textContent,/공용 저장 대기/);assert.equal(s.messages.size,2);s.failMessages=false;await a.tick(20000);assert.equal(s.messages.size,3);assert([...s.messages.values()].some(x=>x.message.text==='연결 복구 후 공유할 대화'));}finally{release();delete s.deferFull;await flush();a.close()}
});

test('a daily MYBOX snapshot receives newer messages through the existing revision delta',async()=>{
 const s=server();s.snapshot=new Map(s.messages);s.snapshotCursor=100;s.revision=101;s.messages.set('new',{id:'new',revision:101,message:{room:'업무방',date:'2026-12-22',time:'오전 9:00',author:'직원',text:'압축 사본 이후의 새 대화'}});const d=await device('이보배',s);
 try{await d.tick(20000);assert.match(d.host.textContent,/압축 사본 이후의 새 대화/);assert.equal(d.calls.full,1);assert(d.calls.changes>0);}finally{d.close();}
});
