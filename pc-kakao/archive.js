(function(root){'use strict';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const normal=v=>String(v||'').toLowerCase().replace(/[\s()-]/g,'');
function parse(text,room){let date='',out=[],last=null;for(const line of String(text).replace(/^\uFEFF/,'').split(/\r\n|\r|\n/)){let m=line.match(/^-*\s*(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일(?:\s+[월화수목금토일]요일)?\s*-*\s*$/);if(m){date=m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');last=null;continue}m=line.match(/^\[([^\]]+)\]\s*\[((?:오전|오후)?\s*\d{1,2}:\d{2})\]\s?(.*)$/);if(m){last={room,date,time:m[2],author:m[1],text:m[3],source:'카톡 내보내기'};out.push(last);continue}m=line.match(/^(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일\s*((?:오전|오후)?\s*\d{1,2}:\d{2}),\s*(.+?)\s*:\s?(.*)$/);if(m){last={room,date:m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0'),time:m[4],author:m[5],text:m[6],source:'카톡 내보내기'};out.push(last);continue}if(last)last.text+='\n'+line}if(!out.length&&text.trim())out=[{room,date:'',time:'',author:'미확인',text:text.trim(),source:'원문 보관 (날짜·작성자 미확인)'}];return out}
async function readUploadFile(file){
 if(typeof file.arrayBuffer!=='function'){
  const text=await file.text();
  if(text.includes('\uFFFD'))throw Error('글자를 정확히 읽지 못했습니다. 카톡에서 다시 내보낸 원본 TXT를 올려주세요.');
  return text.replace(/^\uFEFF/,'');
 }
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(!bytes.length)throw Error('빈 파일입니다. 카톡 내보내기가 끝난 파일을 선택하세요.');
 if(bytes[0]===255&&bytes[1]===254)return new TextDecoder('utf-16le',{fatal:true}).decode(bytes).replace(/^\uFEFF/,'');
 if(bytes[0]===254&&bytes[1]===255)return new TextDecoder('utf-16be',{fatal:true}).decode(bytes).replace(/^\uFEFF/,'');
 try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/^\uFEFF/,'');}
 catch{
  try{return new TextDecoder('euc-kr',{fatal:true}).decode(bytes);}
  catch{throw Error('파일의 한글 인코딩을 읽지 못했습니다. 카톡에서 다시 내보낸 원본 TXT를 올려주세요.');}
 }
}
function timeKey(v){const m=String(v||'').match(/(오전|오후)?\s*(\d{1,2}):(\d{2})/);if(!m)return '';let h=Number(m[2]);if(m[1]){h%=12;if(m[1]==='오후')h+=12}return String(h).padStart(2,'0')+':'+m[3]}
async function openStore(){return new Promise((resolve,reject)=>{const r=indexedDB.open('landmaker-kakao-only-v1',3);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('sharedState'))r.result.createObjectStore('sharedState',{keyPath:'id'});if(!r.result.objectStoreNames.contains('messages'))r.result.createObjectStore('messages',{keyPath:'id'});if(!r.result.objectStoreNames.contains('roomAliases'))r.result.createObjectStore('roomAliases',{keyPath:'id'})};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
async function sharedCache(scope,value){const db=await openStore();try{return await new Promise((resolve,reject)=>{const tx=db.transaction('sharedState',value?'readwrite':'readonly'),store=tx.objectStore('sharedState'),req=value?store.put({id:scope,...value}):store.get(scope);tx.oncomplete=()=>resolve(value||req.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})}finally{db.close()}}
async function list(scope){const db=await openStore();return new Promise((resolve,reject)=>{const tx=db.transaction(['messages','roomAliases'],'readonly'),messages=tx.objectStore('messages').getAll(),aliases=tx.objectStore('roomAliases').getAll();tx.oncomplete=()=>{db.close();const map=new Map(aliases.result.filter(x=>x.scope===scope).map(x=>[x.from,x.to])),groups=new Map();for(const original of messages.result.filter(x=>x.scope===scope)){let room=original.room;const visited=new Set();while(map.has(room)&&!visited.has(room)){visited.add(room);room=map.get(room)}const row={...original,room,originalRoom:original.originalRoom||original.room},sig=signature(scope,row);if(!groups.has(sig))groups.set(sig,new Map());const sources=groups.get(sig);if(!sources.has(row.originalRoom))sources.set(row.originalRoom,[]);sources.get(row.originalRoom).push(row)}const out=[];for(const sources of groups.values()){const positions=new Map();for(const source of sources.values()){let sequential=0;for(const row of source){const n=Number.isInteger(row.occurrence)?row.occurrence:sequential++;if(!positions.has(n))positions.set(n,row)}}out.push(...[...positions.entries()].sort((a,b)=>a[0]-b[0]).map(x=>x[1]))}resolve(out)};tx.onerror=()=>{db.close();reject(tx.error)}})}
async function linkRoom(scope,from,to){if(!from||!to||from===to)return;const db=await openStore();await new Promise((resolve,reject)=>{const tx=db.transaction('roomAliases','readwrite');tx.objectStore('roomAliases').put({id:JSON.stringify([scope,from]),scope,from,to});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});db.close()}
function legacyMatches(existing,incoming){if(!incoming.length||existing.some(x=>x.room===incoming[0].room))return [];const wanted=new Set(incoming.map(x=>signature('',{...x,room:''}))),groups=new Map();for(const row of existing){if(!/^KakaoTalk[_-]\d{8}/i.test(row.room))continue;if(!groups.has(row.room))groups.set(row.room,[]);groups.get(row.room).push(row)}return [...groups.entries()].filter(([room,rows])=>{const matches=rows.filter(row=>wanted.has(signature('',{...row,room:''})));return new Set(matches.map(row=>signature('',{...row,room:''}))).size>=3&&matches.some(x=>x.text.length>=20)}).map(([room])=>room)}
function detectRoom(text){for(const line of String(text||'').replace(/^\uFEFF/,'').split(/\r\n|\r|\n/).slice(0,10)){const m=line.trim().match(/^(.+?)\s*님과\s*카카오톡\s*대화\s*$/);if(m)return m[1].trim()}return ''}
function signature(scope,row){return JSON.stringify([scope,String(row.room||'').normalize('NFC').trim(),row.date||'',timeKey(row.time)||row.time||'',String(row.author||'').normalize('NFC').trim(),String(row.text||'').replace(/\r\n?/g,'\n').replace(/\n+$/,'')])}
function mergeKnownRows(scope,...groups){
 const out=new Map();
 for(const group of groups){
  const counts=new Map();
  for(const row of group){
   const sig=signature(scope,row),n=Number.isInteger(row.occurrence)?row.occurrence:counts.get(sig)||0;
   counts.set(sig,n+1);
   const key=sig+'|'+n;
   if(!out.has(key))out.set(key,row);
  }
 }
 return [...out.values()];
}
async function put(scope,rows,knownRows=[]){const previous=mergeKnownRows(scope,await list(scope),knownRows),existing=new Map(),ordinals=new Map();for(const row of previous){const k=signature(scope,row);if(!ordinals.has(k))ordinals.set(k,new Set());ordinals.get(k).add(Number.isInteger(row.occurrence)?row.occurrence:existing.get(k)||0);existing.set(k,(existing.get(k)||0)+1)}const occurrence=new Map(),items=[];let duplicateCount=0;for(const row of rows){const sig=signature(scope,row),n=Number.isInteger(row.occurrence)?row.occurrence:occurrence.get(sig)||0;occurrence.set(sig,n+1);if(Number.isInteger(row.occurrence)?ordinals.get(sig)?.has(n):n<(existing.get(sig)||0)){duplicateCount++;continue}const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(sig+'|'+n)),id=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');items.push({...row,id,scope,occurrence:n,importedAt:new Date().toISOString()})}if(items.length){const db=await openStore();await new Promise((resolve,reject)=>{const tx=db.transaction('messages','readwrite');for(const x of items)tx.objectStore('messages').put(x);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)});db.close()}return {newCount:items.length,duplicateCount,totalInput:rows.length,items}}

async function kakaoSharedRows(rows){
 const counts=new Map();
 return Promise.all(rows.map(async ({room,date,time,author,text,source,occurrence})=>{
  const message={room,date,time,author,text,source},sig=signature('shared',message),i=Number.isInteger(occurrence)?occurrence:counts.get(sig)||0;
  counts.set(sig,i+1);
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(sig+'|'+i));
  return {id:Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join(''),message};
 }));
}
function kakaoCloud(){
 async function call(table,query,body,merge){
  await ensureFreshAuth();if(!authToken)throw Error('직원 로그인이 필요합니다.');
  const headers={apikey:SB_KEY,Authorization:'Bearer '+authToken};
  if(body)Object.assign(headers,{'Content-Type':'application/json',Prefer:'resolution='+(merge?'merge':'ignore')+'-duplicates,return=minimal'});
  const r=await fetchWithTimeout(SB_URL+'/rest/v1/lm_kakao_shared_'+table+query,{headers,...(body?{method:'POST',body:JSON.stringify(body)}:{})});
  if(!r.ok)throw Error('공용 보관함 연결 오류 ('+r.status+')');
  return body?null:r.json();
 }
 return {
  async list(table,order,onPage){
   if(table==='messages'&&window.lmArchiveClient){const snapshot=await window.lmArchiveClient.read('lm_kakao_shared_messages');if(snapshot){const rows=window.LMOfflineQuery.select(snapshot.rows,{order},false);Object.defineProperty(rows,'snapshotCursor',{value:String(snapshot.cursor||0)});onPage?.(rows);return rows;}}
   const rows=[];
   for(let offset=0;;offset+=500){
    const batch=await call(table,'?order='+order+'&limit=500&offset='+offset);
    rows.push(...batch);onPage?.(rows);if(batch.length<500)return rows;
   }
  },
  async changes(after){
   let cursor=String(after||'0'),all=[];
   for(;;){const batch=await call('messages','?revision=gt.'+cursor+'&order=revision.asc,id.asc&limit=500');all.push(...batch);if(batch.length)cursor=String(batch[batch.length-1].revision);if(batch.length<500)return {rows:all,cursor};}
  },
  async write(table,rows,merge=false){
   for(let i=0;i<rows.length;i+=50)await call(table,'',rows.slice(i,i+50),merge);
  }
 };
}


async function putLive(scope,messages){
 const candidates=await Promise.all(messages.map(async row=>{
  const sig=signature(scope,row);
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(sig+'|'+row.occurrence));
  return {...row,id:Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join(''),scope,importedAt:new Date().toISOString()};
 }));
 const unique=[...new Map(candidates.map(row=>[row.id,row])).values()],items=[];
 const db=await openStore();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('messages','readwrite'),store=tx.objectStore('messages');
  for(const row of unique){
   const request=store.get(row.id);
   request.onsuccess=()=>{if(!request.result){store.put(row);items.push(row);}};
  }
  tx.oncomplete=()=>{db.close();resolve({newCount:items.length,duplicateCount:messages.length-items.length,items});};
  tx.onerror=()=>{db.close();reject(tx.error);};
  tx.onabort=()=>{db.close();reject(tx.error||Error('자동수집 대화 보관 실패'));};
 });
}

async function mountLiveLink(host,scope,cloud,onAdded){
 const box=host.querySelector('[data-kakao-live]');if(!box)return;
 box.innerHTML='<b>PC 카톡 자동 가져오기 · 시험판</b><p>PC 프로그램에서 업무방을 선택해 시작한 뒤 자동수집 파일을 한 번 연결하세요. 이 화면을 열어 두면 새 글을 10초마다 확인합니다.</p><button type="button" data-live-connect>자동수집 파일 연결</button> <button type="button" class="alt" data-live-stop disabled>연결 중지</button><small data-live-status role="status" style="display:block;margin-top:8px">연결 전 · 문서 폴더의 LandmakerKakao / landmaker-kakao-live.jsonl 파일을 선택하세요.</small>';
 const $=selector=>box.querySelector(selector);
 let state=null,busy=false,stopped=false;
 const report=message=>{if(box.isConnected)$('[data-live-status]').textContent=message;};
 async function settings(value){
  return new Promise((resolve,reject)=>{
   const request=indexedDB.open('landmaker-kakao-live-link-v1',1);
   request.onupgradeneeded=()=>request.result.createObjectStore('links');
   request.onerror=()=>reject(request.error);
   request.onsuccess=()=>{
    const db=request.result,tx=db.transaction('links',value?'readwrite':'readonly');
    const op=value?tx.objectStore('links').put(value,scope):tx.objectStore('links').get(scope);
    tx.oncomplete=()=>{db.close();resolve(value||op.result);};
    tx.onerror=()=>{db.close();reject(tx.error);};
    tx.onabort=()=>{db.close();reject(tx.error||Error('연결 설정 저장 실패'));};
   };
  });
 }
 async function poll(){
  if(!state||busy||stopped||!box.isConnected)return;
  busy=true;
  try{
   if(await state.handle.queryPermission({mode:'read'})!=='granted'){
    report('파일 읽기 권한이 필요합니다. 자동수집 파일 연결을 다시 눌러주세요.');return;
   }
   const file=await state.handle.getFile();
   let offset=state.offset||0;
   if(file.size<offset||(file.size===offset&&state.modified&&file.lastModified!==state.modified))offset=0;
   if(offset===file.size){report('연결됨 · 새 대화 대기 중 · '+new Date().toLocaleTimeString('ko-KR'));return;}
   const bytes=new Uint8Array(await file.slice(offset,offset+2097152).arrayBuffer());
   let end=-1,lines=0;
   for(let i=0;i<bytes.length;i++)if(bytes[i]===10){end=i;if(++lines===100)break;}
   if(end<0){report('PC 프로그램의 대화 기록 완료를 기다리는 중…');return;}
   const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes.slice(0,end+1));
   const records=text.trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
   const messages=records.map(record=>{
    const m=record.message;
    if(record.format!=='landmaker-kakao-live-v1'||!m||typeof m.room!=='string'||!m.room.trim()||typeof m.text!=='string'||typeof m.author!=='string'||typeof m.time!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(m.date)||!Number.isInteger(m.occurrence)||m.occurrence<0)throw Error('지원하지 않는 자동수집 기록입니다.');
    return {...m,source:'PC 카톡 자동수집'};
   });
   const result=await putLive(scope,messages),keyed=await kakaoSharedRows(messages);
   if(cloud)await cloud.write('messages',keyed);
   const next={handle:state.handle,offset:offset+end+1,modified:file.lastModified,enabled:!stopped};
   await settings(next);state=next;
   await onAdded(result.items||[],keyed);
   report('자동 반영 완료 · 새 대화 '+result.newCount+'건 · '+(cloud?'공용 저장 완료':'이 PC 보관 완료'));
  }catch(error){report('자동 반영 대기 · '+error.message+' · 10초 후 재시도합니다.');}
  finally{busy=false;}
 }
 $('[data-live-connect]').onclick=async()=>{
  if(typeof window.showOpenFilePicker!=='function'){report('이 브라우저는 자동수집 파일 연결을 지원하지 않습니다. 최신 Chrome 또는 Edge에서 열어주세요.');return;}
  try{
   const [handle]=await window.showOpenFilePicker({multiple:false,types:[{description:'카톡 자동수집 기록',accept:{'text/plain':['.jsonl']}}]});
   if(handle.name!=='landmaker-kakao-live.jsonl')throw Error('landmaker-kakao-live.jsonl 파일을 선택하세요.');
   if(busy)throw Error('진행 중인 저장 완료 후 다시 연결하세요.');
   if(!state||!(await handle.isSameEntry(state.handle)))state={handle,offset:0,modified:0};
   stopped=false;state.enabled=true;await settings(state);$('[data-live-stop]').disabled=false;await poll();
  }catch(error){if(error.name!=='AbortError')report(error.message);}
 };
 $('[data-live-stop]').onclick=async()=>{stopped=true;if(state){state.enabled=false;await settings(state);}$('[data-live-stop]').disabled=true;report('연결 중지 · PC에 보관된 대화는 유지됩니다.');};
 const timer=setInterval(()=>{if(!box.isConnected){clearInterval(timer);return;}void poll();},10000);
 try{
  state=await settings();
  if(state&&state.enabled!==false&&await state.handle.queryPermission({mode:'read'})==='granted'){$('[data-live-stop]').disabled=false;void poll();}
 }catch(error){report('파일 연결 설정을 읽지 못했습니다. 다시 연결하세요.');}
}

async function view(host,scope='직원',openMessage,cloud=null){const viewToken={};host.__lmKakaoView=viewToken;const active=()=>host.isConnected&&host.__lmKakaoView===viewToken;host.innerHTML=`<section class="panel"><h2>PC 카톡 · 업무대화 보관</h2>${cloud?`<p>새로 가져온 업무방 대화는 직원 공용으로 저장되며 자동 동기화됩니다. 입력확인은 직원 공용이며 이보배 계정에서 수정합니다. 북마크는 내 계정에만 저장되며 내 다른 기기에서도 이어서 볼 수 있습니다.</p><div class="row"><button type="button" data-cloud-reload>공용 대화 새로고침</button><button type="button" class="alt" data-cloud-publish>이 PC의 기존 업무대화 공유</button><small role="status" data-cloud-status></small></div>`:''}<details style="margin-bottom:14px"><summary>기존 자동수집 파일 연결 (선택)</summary><button type="button" class="alt" data-kakao-live-enable>기존 파일 연결 기능 열기</button><section data-kakao-live></section></details><section data-kakao-upload-top aria-label="카톡 파일 추가" style="border:1px solid #cce1e3;border-radius:8px;padding:12px;margin-bottom:14px"><label>업무방 이름<input data-kakao-room placeholder="원문에서 자동 인식 · 없으면 기존 업무방 이름 입력" list="lmKakaoRoomNames"></label><datalist id="lmKakaoRoomNames" data-kakao-room-names></datalist><div data-kakao-filename-guide style="padding:12px;border:1px solid #9bc5c5;border-radius:8px;background:#eff8f7;margin:12px 0"><b>카톡 파일 업로드 안내</b><p>카톡에서 내보낸 TXT를 이름을 바꾸지 않고 그대로 올려도 됩니다. 업무방 이름은 파일 내용에서 인식하고, 기존 대화는 유지하며 새 대화만 추가합니다.</p><div class="row"><input type="text" data-kakao-filename readonly aria-label="복사용 카톡 파일명" value="광장지인_업무단톡방.txt" style="max-width:340px;user-select:text"><button type="button" data-kakao-copy-filename>파일명 복사</button></div><small data-kakao-copy-status role="status">파일명을 마우스로 선택해서 복사할 수도 있습니다.</small></div><label>카카오톡 내보내기 TXT / 카톡자료 백업 JSON<input type="file" data-kakao-file accept=".txt,.json"></label><button type="button" class="alt" data-kakao-refresh>카톡 내용 새로고침</button><p class="muted">파일을 선택하면 바로 보관합니다. 같은 파일을 다시 올려도 중복은 제외합니다. 업로드 결과와 공용 저장 상태를 아래에서 확인하세요.</p><p data-kakao-preview-status role="status"></p><div data-kakao-legacy hidden style="padding:12px;border:1px solid #b7d0d5"><p>같은 대화가 들어 있는 기존 파일명 방을 찾았습니다. 같은 업무방인지 확인하고 연결하면 원문을 지우지 않고 중복 표시를 줄일 수 있습니다.</p><div data-kakao-legacy-options></div><button type="button" data-kakao-link-rooms>선택한 기존 방 연결 후 보관</button><button type="button" class="alt" data-kakao-separate>별도 방으로 보관</button></div></section><section data-kakao-search-area aria-label="보관 대화 검색"><div data-kakao-fixed-tools aria-label="북마크 및 대화 검색" style="position:sticky;top:0;z-index:5;background:#fff;padding-bottom:2px;box-shadow:0 4px 8px #173d4412"><div data-kakao-bookmark-bar style="background:#eaf6f5;border:1px solid #90bdc3;border-radius:8px;padding:12px"><b>내 북마크 · 여러 개 저장</b><p data-kakao-bookmark-label>아직 북마크가 없습니다. 입력을 마친 대화에서 ‘여기까지 입력’을 누르세요.</p><select data-kakao-bookmark-select aria-label="저장한 북마크 선택" style="max-width:100%;margin-bottom:8px"><option value="">저장한 북마크 없음</option></select><button type="button" data-kakao-bookmark-go disabled>북마크로 이동 · 이어서 입력</button> <button type="button" class="alt" data-kakao-bookmark-clear disabled>북마크 해제</button></div><div class="row"><input data-kakao-query type="search" placeholder="지번 · 업체명 · 전화번호 · 대화내용 검색" aria-label="카톡 대화 검색" style="min-width:280px;flex:1"><select data-kakao-author-filter aria-label="작성자 선택"><option value="">전체 작성자</option></select><select data-kakao-room-filter aria-label="업무방 선택"><option value="">전체 업무방</option></select><button type="button" data-kakao-find>검색</button><button type="button" class="alt" data-kakao-completed aria-pressed="false">입력완료만 보기</button><button type="button" data-kakao-backup>카톡자료 백업</button></div></div><p data-kakao-status role="status"></p><p data-kakao-receipt role="status" style="color:#075c60;font-weight:700"></p><div data-kakao-results></div><div class="row"><button type="button" data-kakao-prev>위쪽 대화 더 보기</button><button type="button" data-kakao-next>아래쪽 대화 더 보기</button></div></section><hr><details data-kakao-import><summary>가져온 파일 원문 / 연결 확인 (읽기 전용)</summary><p>파일을 선택하면 원문 그대로 자동 보관하고, 이미 보관된 대화는 제외해 새 대화만 추가합니다. 원문은 수정할 수 없습니다.</p><label>대화 원문 · 읽기 전용<textarea data-kakao-raw readonly aria-readonly="true" spellcheck="false" rows="8" style="max-height:300px;overflow:auto;background:#f5f8f9" placeholder="파일을 선택하면 원문이 표시됩니다. 수정할 수 없습니다."></textarea></label><div class="row"><button type="button" data-kakao-preview>내용 미리보기</button><button type="button" data-kakao-save disabled>미리본 내용 보관</button></div><pre data-kakao-preview-text style="white-space:pre-wrap;max-height:250px;overflow:auto"></pre></details><p class="muted">동기화 후 다른 직원과 컴퓨터에서도 대화를 볼 수 있습니다. 대화 내용은 매물·고객·일정에 자동 등록되지 않습니다.</p></section>`;const $=q=>host.querySelector(q);let rows=[],preview=[],page=0,sourceText='',sourceMessages=null,manualRoom='',rangeStart=0,rangeEnd=100,completedOnly=false,uploadBusy=false;
const bookmarkKey='landmaker-kakao-progress-'+scope;let bookmarks=[],bookmark=null;try{const saved=JSON.parse(localStorage.getItem(bookmarkKey)||'null');bookmarks=Array.isArray(saved)?saved:saved?[saved]:[];bookmark=bookmarks[0]||null}catch{}
const canMark=!cloud||String(scope).trim()==='이보배';
if(cloud){bookmarks=[];bookmark=null;}
let lastMarks=[],lastBookmarks=[],sharedMemos=new Map(),mutationEpoch=0,marksFlight=null,messagesLoaded=false,messageCursor='0',deltaFlight=null;
const pendingMemos=new Set(),memoDrafts=new Map();let localDirty=true,publishFlight=null;const pendingIds=new Set();
const cloudStatus=message=>{const el=$('[data-cloud-status]');if(el)el.textContent=message;};
async function cloudMark(id,kind,enabled){
 if(kind==='checked'&&!canMark)throw Error('이보배 계정에서만 입력확인을 수정할 수 있습니다.');
 const row=rows.find(x=>x.id===id);
 if(!row)throw Error('대화를 찾지 못했어요.');
 mutationEpoch++;
 try{
  if(!row.cloudId){const [shared]=await kakaoSharedRows([row]);await cloud.write('messages',[shared]);row.cloudId=shared.id;}
  if(kind==='bookmark'){
   await cloud.write('bookmarks',[{message_id:row.cloudId,enabled}],true);
   lastBookmarks=[...lastBookmarks.filter(x=>x.message_id!==row.cloudId),{message_id:row.cloudId,enabled}];
  }else{
   await cloud.write('marks',[{message_id:row.cloudId,kind,enabled}],true);
   lastMarks=[...lastMarks.filter(x=>x.message_id!==row.cloudId||x.kind!==kind),{message_id:row.cloudId,kind,enabled}];
  }
 }finally{mutationEpoch++;}

}
const sameMark=(x,b)=>!!b&&(x.id===b.id||(!x.id&&signature(scope,x)===b.signature));
function bookmarkLabel(){const select=$('[data-kakao-bookmark-select]');select.innerHTML=bookmarks.length?bookmarks.map((b,i)=>`<option value="${i}">${esc([b.room,b.date,b.time,b.author,b.preview].filter(Boolean).join(' · '))}</option>`).join(''):'<option value="">저장한 북마크 없음</option>';if(bookmark)select.value=String(bookmarks.indexOf(bookmark));$('[data-kakao-bookmark-label]').textContent=bookmarks.length?'북마크 '+bookmarks.length+'개 · 목록에서 선택한 뒤 이동하거나 해당 북마크만 해제할 수 있습니다.':'대화마다 ‘☆ 북마크 추가’를 눌러 여러 개 저장하세요.';$('[data-kakao-bookmark-go]').disabled=!bookmark;$('[data-kakao-bookmark-clear]').disabled=!bookmark}
const marked=x=>bookmarks.some(b=>sameMark(x,b));
const checkedKey='landmaker-kakao-checked-'+scope;let checked=new Set();try{const stored=JSON.parse(localStorage.getItem(checkedKey)||'[]');if(Array.isArray(stored))checked=new Set(stored.filter(x=>typeof x==='string'));}catch{}
const status=t=>$('[data-kakao-status]').textContent=t;
const photoMemoKey=id=>'landmaker-kakao-photo-memo-'+JSON.stringify([scope,id]);
const photoMessage=text=>/^(?:사진(?:\s*\d+장|을 보냈습니다[.!]?)?|\[사진\]|Photo(?:s)?|\[Photo\])$/i.test(String(text||'').trim());
function photoMemo(row){
 if(!photoMessage(row.text))return '';
 let memo='';
 try{memo=memoDrafts.has(row.id)?memoDrafts.get(row.id):sharedMemos.has(row.cloudId)?sharedMemos.get(row.cloudId):(localStorage.getItem(photoMemoKey(row.id))||'')}catch{}
 return `<form data-kakao-photo-memo="${esc(row.id)}" style="clear:both;margin-top:6px"><label style="font-size:.85em">사진 메모<input name="memo" value="${esc(memo)}" placeholder="예: 창고 출입구 사진" maxlength="160" style="padding:4px 8px"></label><button type="submit" class="alt" style="font-size:.85em;padding:4px 8px">저장</button> <small role="status"></small></form>`;
}
$('[data-kakao-results]').addEventListener('submit',async event=>{
 const form=event.target.closest('[data-kakao-photo-memo]');if(!form)return;event.preventDefault();
 const row=rows.find(x=>x.id===form.dataset.kakaoPhotoMemo);if(!row||pendingMemos.has(row.id))return;
 const memo=form.elements.memo.value.trim(),feedback=form.querySelector('[role=status]'),button=form.querySelector('button');
 pendingMemos.add(row.id);button.disabled=true;mutationEpoch++;
 try{
  if(cloud){
   if(!row.cloudId){const [shared]=await kakaoSharedRows([row]);await cloud.write('messages',[shared]);row.cloudId=shared.id;}
   await cloud.write('memos',[{message_id:row.cloudId,memo}],true);sharedMemos.set(row.cloudId,memo);
  }
  // Keep the local copy for recovery; blank text is also synchronized as an explicit removal.
  localStorage.setItem(photoMemoKey(row.id),memo);memoDrafts.delete(row.id);form.elements.memo.value=memo;form.elements.memo.dataset.dirty='false';feedback.textContent=cloud?'공용 저장 완료':'저장됨';
 }catch(error){feedback.textContent='저장 실패 · '+error.message}
 finally{pendingMemos.delete(row.id);button.disabled=false;mutationEpoch++;}
});
$('[data-kakao-results]').addEventListener('input',event=>{
 const form=event.target.closest('[data-kakao-photo-memo]');
 if(form){memoDrafts.set(form.dataset.kakaoPhotoMemo,form.elements.memo.value);form.elements.memo.dataset.dirty='true';form.querySelector('[role=status]').textContent='저장 전';}
});

$('[data-kakao-results]').onchange=async e=>{const box=e.target.closest('[data-kakao-checked]');if(!box)return;const next=new Set(checked),id=box.dataset.kakaoChecked;if(box.checked)next.add(id);else next.delete(id);try{if(cloud){box.disabled=true;await cloudMark(id,'checked',box.checked);box.disabled=false;checked[box.checked?'add':'delete'](id);}else{localStorage.setItem(checkedKey,JSON.stringify([...next]));checked=next;}const card=box.closest('[data-kakao-message-id]');card.style.background=box.checked?'#eeeeee':'#ffffff';card.dataset.inputChecked=String(box.checked);if(completedOnly||box.checked&&!normal($('[data-kakao-query]').value))draw(null,2);}catch(error){box.disabled=!canMark;box.checked=checked.has(id);status('입력확인 체크 저장 실패: '+error.message);}};
$('[data-kakao-bookmark-select]').onchange=e=>{bookmark=bookmarks[Number(e.target.value)]||null;bookmarkLabel()};
$('[data-kakao-bookmark-go]').onclick=()=>{if(!bookmark)return;const x=rows.find(r=>sameMark(r,bookmark));if(!x){status('북마크 대화를 찾지 못했습니다. 해당 대화가 들어 있는 카톡 파일을 가져오세요.');return}$('[data-kakao-query]').value='';$('[data-kakao-room-filter]').value=x.room;$('[data-kakao-author-filter]').value='';draw(x.id);const card=[...host.querySelectorAll('[data-kakao-message-id]')].find(c=>c.dataset.kakaoMessageId===x.id);card?.scrollIntoView?.({block:'center'});card?.setAttribute('tabindex','-1');card?.focus?.({preventScroll:true})};
$('[data-kakao-bookmark-clear]').onclick=async()=>{if(!bookmark)return;try{const selected=bookmark;if(cloud)await cloudMark(selected.id,'bookmark',false);const next=bookmarks.filter(b=>b!==selected);if(!cloud)localStorage.setItem(bookmarkKey,JSON.stringify(next));bookmarks=next;bookmark=bookmarks[0]||null;bookmarkLabel();draw()}catch(error){status('북마크 해제 실패: '+error.message)}};
bookmarkLabel();
$('[data-kakao-filename]').onclick=e=>e.target.select();
$('[data-kakao-copy-filename]').onclick=async()=>{const input=$('[data-kakao-filename]'),message=$('[data-kakao-copy-status]');input.focus();input.select();try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(input.value);message.textContent='파일명을 복사했습니다.'}else if(document.execCommand?.('copy'))message.textContent='파일명을 복사했습니다.';else message.textContent='파일명이 선택됐습니다. Ctrl+C로 복사하세요.'}catch{message.textContent='파일명이 선택됐습니다. Ctrl+C로 복사하세요.'}};
$('[data-kakao-results]').addEventListener('click',event=>{
 const button=event.target.closest('[data-kakao-open]');
 if(!button)return;
 const message=rows.find(row=>row.id===button.dataset.kakaoOpen);
 if(message)openMessage?.(message,scope);
});
function draw(jumpId,extend=0){if(!active())return;const focused=document.activeElement?.closest?.('[data-kakao-photo-memo]'),focusedId=focused?.dataset.kakaoPhotoMemo,start=focused?.elements.memo.selectionStart,end=focused?.elements.memo.selectionEnd;const q=normal($('[data-kakao-query]').value),room=$('[data-kakao-room-filter]').value,author=$('[data-kakao-author-filter]').value,filtered=rows.filter(x=>(x.id===jumpId||(completedOnly?checked.has(x.id):q||!checked.has(x.id)))&&(!room||x.room===room)&&(!author||x.author===author)&&(!q||normal([x.room,x.author,x.date,x.time,x.text].join(' ')).includes(q))).sort((a,b)=>(b.date+' '+timeKey(b.time)).localeCompare(a.date+' '+timeKey(a.time)));if(jumpId){const index=filtered.findIndex(x=>x.id===jumpId);rangeStart=Math.max(0,index-50);rangeEnd=Math.min(filtered.length,index+51)}else if(extend===2){rangeEnd=Math.min(filtered.length,Math.max(rangeEnd,rangeStart+100));if(rangeStart>=rangeEnd)rangeStart=Math.max(0,rangeEnd-100)}else if(extend<0)rangeStart=Math.max(0,rangeStart-100);else if(extend===1)rangeEnd=Math.min(filtered.length,rangeEnd+100);else if(!extend){rangeStart=page*100;rangeEnd=Math.min(filtered.length,rangeStart+100)}status('보관 '+rows.length+'건 · 대화 '+filtered.length+'건 · '+(filtered.length?rangeStart+1:0)+'~'+rangeEnd+'번째 표시 · 앞뒤 대화 계속 불러오기');$('[data-kakao-results]').innerHTML=filtered.slice(rangeStart,rangeEnd).map(x=>`<article data-kakao-message-id="${esc(x.id)}" style="border:${marked(x)?'3px solid #087f83':'1px solid #d9e6e9'};border-radius:8px;padding:12px;margin:10px 0;background:${checked.has(x.id)?'#eeeeee':'#ffffff'}" data-input-checked="${checked.has(x.id)}"><div data-kakao-actions style="float:right;display:flex;align-items:center;gap:10px;margin:0 0 8px 12px;flex-wrap:wrap"><label style="display:inline-flex;align-items:center;gap:7px;margin:0;cursor:pointer;font-size:14px"><input type="checkbox" data-kakao-checked="${esc(x.id)}" aria-label="이 대화 입력확인" ${checked.has(x.id)?'checked':''} ${canMark?'':'disabled'} style="width:18px;height:18px;margin:0">입력확인</label><button type="button" data-kakao-mark="${esc(x.id)}" style="margin:0">${marked(x)?'★ 북마크 저장됨':'☆ 북마크 추가'}</button></div><b>${esc(x.room)} · ${esc(x.author)}</b><small style="display:block">${esc(x.date||'원문 날짜 미확인')} ${esc(x.time)} · ${esc(x.source)}</small>${openMessage?`<button type="button" class="alt" data-kakao-open="${esc(x.id)}" title="고객·매물 연결" style="display:block;clear:both;width:100%;text-align:left;white-space:pre-wrap;overflow-wrap:anywhere;margin-top:8px">${esc(x.text)}</button>`:`<div style="white-space:pre-wrap;margin-top:8px">${esc(x.text)}</div>`}${photoMemo(x)}</article>`).join('')||'<p>검색 결과가 없습니다.</p>';for(const button of host.querySelectorAll('[data-kakao-mark]'))button.onclick=async()=>{const x=rows.find(r=>r.id===button.dataset.kakaoMark);if(!x)return;const next={id:x.id,signature:signature(scope,x),room:x.room,date:x.date,time:x.time,author:x.author,preview:x.text.slice(0,80),query:$('[data-kakao-query]').value,roomFilter:$('[data-kakao-room-filter]').value,authorFilter:$('[data-kakao-author-filter]').value,at:new Date().toISOString()};try{if(cloud)await cloudMark(x.id,'bookmark',true);const existing=bookmarks.find(b=>sameMark(x,b));const all=existing?bookmarks:[next,...bookmarks];if(!cloud)localStorage.setItem(bookmarkKey,JSON.stringify(all));bookmarks=all;bookmark=existing||next;bookmarkLabel();draw(null,2);const card=[...host.querySelectorAll('[data-kakao-message-id]')].find(c=>c.dataset.kakaoMessageId===x.id);card?.scrollIntoView?.({block:'center'});}catch(error){status('북마크 저장 실패: '+error.message)}};$('[data-kakao-prev]').disabled=rangeStart===0;$('[data-kakao-next]').disabled=rangeEnd>=filtered.length;if(focusedId){const form=[...host.querySelectorAll('[data-kakao-photo-memo]')].find(x=>x.dataset.kakaoPhotoMemo===focusedId);if(form){form.elements.memo.focus({preventScroll:true});form.elements.memo.setSelectionRange(start,end);}}}
function applyMarks(){
 const shared=new Map(rows.filter(x=>x.cloudId).map(x=>[x.cloudId,x]));
 for(const mark of lastMarks){const row=shared.get(mark.message_id);if(!row)continue;
  if(mark.kind==='checked'){if(mark.enabled)checked.add(row.id);else checked.delete(row.id);}

 }
 if(cloud)bookmarks=lastBookmarks.filter(b=>b.enabled&&shared.has(b.message_id)).map(b=>{const row=shared.get(b.message_id);return {...row,preview:String(row.text||'').slice(0,80)}});
 bookmarks.sort((a,b)=>(b.date+' '+timeKey(b.time)).localeCompare(a.date+' '+timeKey(a.time)));
 bookmark=bookmarks.find(b=>b.id===bookmark?.id)||bookmarks[0]||null;bookmarkLabel();
}
async function refreshMarks(){
 if(!cloud||marksFlight)return marksFlight;
 const epoch=mutationEpoch;
 marksFlight=(async()=>{
  try{
   const [marks,memos,personal]=await Promise.all([cloud.list('marks','message_id,kind'),cloud.list('memos','message_id'),cloud.list('bookmarks','message_id')]);
   if(!active()||epoch!==mutationEpoch||pendingMemos.size)return;
   const changed=JSON.stringify(lastBookmarks)!==JSON.stringify(personal)||JSON.stringify(lastMarks)!==JSON.stringify(marks)||JSON.stringify([...sharedMemos])!==JSON.stringify(memos.map(x=>[x.message_id,x.memo]));
   lastMarks=marks;lastBookmarks=personal;sharedMemos=new Map(memos.map(x=>[x.message_id,x.memo]));applyMarks();
   if(changed){
    // Do not replace a photo note the user is typing. The next poll renders the latest shared state.
    const editing=host.querySelector('[data-kakao-photo-memo] input:focus,[data-kakao-photo-memo] input[data-dirty="true"]');
    if(!editing)draw(null,2);
   }
  }catch(error){cloudStatus('공용 변경 확인 실패 · 자동 재시도 · '+error.message);}
 })();try{await marksFlight}finally{marksFlight=null}
}
async function publishPending(){
 if(!cloud||!pendingIds.size)return;
 if(publishFlight)return publishFlight;
 publishFlight=(async()=>{const local=(await list(scope)).filter(x=>pendingIds.has(x.id)),keyed=await kakaoSharedRows(local);await cloud.write('messages',keyed);const ids=new Map(local.map((x,i)=>[x.id,keyed[i].id]));for(const row of rows)if(ids.has(row.id))row.cloudId=ids.get(row.id);for(const row of local)pendingIds.delete(row.id);await sharedCache(scope+'/outbox',{ids:[...pendingIds]});cloudStatus('공용 저장 완료 · 다른 PC에서 자동으로 확인합니다.');const receipt=$('[data-kakao-receipt]');if(!pendingIds.size&&receipt?.textContent.includes('공용 저장 대기'))receipt.textContent='공용 저장 완료 · 다른 PC에서 자동으로 확인합니다.';})();
 try{await publishFlight}finally{publishFlight=null}
 if(pendingIds.size)return publishPending();
}
async function refreshDelta(){
 if(!cloud?.changes)return;
 if(deltaFlight)return deltaFlight;
 deltaFlight=(async()=>{const delta=await cloud.changes(messageCursor);if(!active())return;const known=new Map(rows.map(x=>[x.cloudId||x.id,x]));for(const item of delta.rows){const previous=known.get(item.id);known.set(item.id,{...item.message,id:previous?.id||item.id,cloudId:item.id});}rows=[...known.values()];messageCursor=delta.cursor;applyMarks();if(delta.rows.length)draw(null,2);cloudStatus('공용 자동 동기화 · '+new Date().toLocaleTimeString('ko-KR')+' · 새 대화 '+delta.rows.length+'건');if(messagesLoaded&&delta.rows.length)await cacheMessages();})();
 try{return await deltaFlight}finally{deltaFlight=null}
}
async function cacheMessages(){try{await sharedCache(scope,{cursor:messageCursor,rows:rows.filter(x=>x.cloudId).map(({id,cloudId,room,date,time,author,text,source,occurrence})=>({id,cloudId,room,date,time,author,text,source,occurrence}))})}catch{cloudStatus('공용 연결 유지 · 이 PC의 빠른 로딩 사본 저장 실패')}}
async function refresh(){
 if(cloud&&messagesLoaded&&cloud.changes){await refreshDelta();}else{
  const local=await list(scope);if(!rows.length&&local.length){rows=local;draw();}
  if(cloud){
   const keyed=await kakaoSharedRows(local),localIds=new Map(keyed.map((x,i)=>[x.id,local[i].id]));
   function showMessages(messages){
    if(!active())return;const common=new Map(messages.map(({id,message})=>[id,{...message,id:localIds.get(id)||id,cloudId:id}]));
    for(const row of rows)if(row.cloudId&&!common.has(row.cloudId))common.set(row.cloudId,row);rows=[...common.values(),...local.filter((_,i)=>!common.has(keyed[i].id))];applyMarks();draw(null,2);
   }
   const messages=await cloud.list('messages','message->>date.desc,id',batch=>{cloudStatus('공용 대화 불러오는 중 · '+batch.length.toLocaleString()+'건');if(batch.length===500)showMessages(batch);});
   showMessages(messages);if(messages.snapshotCursor!==undefined)messageCursor=messages.snapshotCursor;messagesLoaded=true;
   // Revisions start at zero so uploads committed during the initial paginated read are replayed safely.
   await refreshDelta();await cacheMessages();cloudStatus('공용 '+rows.length+'건 · 변경사항 자동 반영 중');
  }else rows=local;
 }
const filter=$('[data-kakao-room-filter]'),selected=filter.value;filter.innerHTML='<option value="">전체 업무방</option>'+[...new Set(rows.map(x=>x.room))].sort().map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('');filter.value=selected;const authorFilter=$('[data-kakao-author-filter]'),chosen=authorFilter.value;authorFilter.innerHTML='<option value="">전체 작성자</option>'+[...new Set(rows.map(x=>x.author).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ko')).map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('');authorFilter.value=chosen;$('[data-kakao-room-names]').innerHTML=[...new Set(rows.map(x=>x.room))].sort().map(v=>`<option value="${esc(v)}"></option>`).join('');draw()}
function receiptText(result){return '보관 완료 · 신규 '+result.newCount+'건 / 중복 제외 '+result.duplicateCount+'건 / 전체 보관 '+rows.length+'건'}
async function storePreview(){
 const button=$('[data-kakao-save]'),file=$('[data-kakao-file]');
 button.disabled=true;file.disabled=true;
 try{
  const result=await put(scope,preview,cloud?rows:[]);if(result.newCount)localDirty=true;
  rows=mergeKnownRows(scope,rows,await list(scope));
  if(result.newCount){
   $('[data-kakao-query]').value='';$('[data-kakao-room-filter]').value='';$('[data-kakao-author-filter]').value='';
   completedOnly=false;$('[data-kakao-completed]').textContent='입력완료만 보기';$('[data-kakao-completed]').setAttribute('aria-pressed','false');
   page=0;
  }
  draw();
  let shared=false;
  if(cloud&&result.items.length){
   cloudStatus('신규 대화 '+result.items.length+'건 공용 저장 중…');
   try{
    for(const row of result.items)pendingIds.add(row.id);await sharedCache(scope+'/outbox',{ids:[...pendingIds]});await publishPending();
    shared=true;
    if(startCloudSync)void startCloudSync(true);
    cloudStatus('신규 대화 '+result.items.length+'건 공용 저장 완료');
   }catch(error){
    cloudStatus('이 PC에 보관됨 · 공용 저장 재시도 대기 · '+error.message);
   }
  }else if(cloud)shared=await startCloudSync(true);
  if(!cloud)await refresh();
  const uncertain=preview.filter(row=>!row.date||!row.author||row.author==='미확인').length;
  const warning=uncertain?' · 날짜·작성자 미확인 '+uncertain+'건은 원문으로 보관했습니다.':'';
  const message=(cloud?(shared?'공용 저장 완료 · ':'이 PC에 보관 완료 · 공용 저장 대기 중 · '):'')+'신규 '+result.newCount+'건 / 중복 제외 '+result.duplicateCount+'건'+warning;
  $('[data-kakao-preview-status]').textContent=message;
  $('[data-kakao-receipt]').textContent=message;
  try{localStorage.setItem('landmaker-kakao-receipt-'+scope,JSON.stringify({message,at:new Date().toISOString()}))}catch{}
  return result;
 }catch(error){
  $('[data-kakao-preview-status]').textContent='보관 실패 · '+error.message;
  button.disabled=false;
 }finally{file.disabled=false;}
}
function invalidate(){$('[data-kakao-legacy]').hidden=true;preview=[];$('[data-kakao-save]').disabled=true;$('[data-kakao-preview-status]').textContent='내용이 바뀌었습니다. 미리보기를 다시 눌러주세요.'}
$('[data-kakao-file]').onchange=async e=>{const file=e.target.files[0];if(!file)return;if(uploadBusy)return;uploadBusy=true;e.target.disabled=true;$('[data-kakao-preview-status]').textContent='파일을 읽는 중…';sourceText='';sourceMessages=null;invalidate();try{if(file.size>30*1024*1024)throw Error('30MB 이하 파일로 나누어 가져오세요.');let text=await readUploadFile(file);if(!text.trim())throw Error('빈 파일입니다. 내보내기가 끝난 TXT를 선택하세요.');if(file.name.toLowerCase().endsWith('.json')){const j=JSON.parse(text.replace(/^\uFEFF/,''));if(j.format==='landmaker-kakao-probe-v1'){if(!j.rawText||['메시지 입력','메시지를 입력하세요.'].includes(String(j.rawText).trim()))throw Error('읽을 수 있는 대화 본문이 없습니다. 카톡에서 TXT 내보내기를 사용하세요.');$('[data-kakao-room]').value=j.room||'';text=j.rawText}else if(j.format==='landmaker-kakao-backup-v1'&&Array.isArray(j.messages)){sourceMessages=j.messages.map(x=>({room:String(x.room||''),date:String(x.date||''),time:String(x.time||''),author:String(x.author||''),text:String(x.text||''),source:String(x.source||'카톡자료 백업'),...(Number.isInteger(x.occurrence)&&x.occurrence>=0?{occurrence:x.occurrence}:{})}));preview=sourceMessages.map(x=>({...x}));$('[data-kakao-raw]').value='백업 대화 '+preview.length+'건 (원문은 아래 미리보기에서 확인)';$('[data-kakao-preview-text]').textContent=preview.slice(0,10).map(x=>x.room+' · '+x.text).join('\n\n');$('[data-kakao-preview-status]').textContent=preview.length+'건 백업 미리보기';$('[data-kakao-save]').disabled=!preview.length;if(preview.length)await storePreview();return}else throw Error('지원하지 않는 카톡 JSON 파일입니다.')}else{const detected=detectRoom(text);if(!manualRoom&&detected)$('[data-kakao-room]').value=detected}sourceText=text;$('[data-kakao-raw]').value=sourceText;invalidate();if($('[data-kakao-room]').value.trim()){preview=parse(sourceText,$('[data-kakao-room]').value.trim());$('[data-kakao-preview-text]').textContent=preview.slice(0,10).map(x=>[x.date,x.time,x.author,x.text].join(' · ')).join('\n\n');if(preview.length){const matches=legacyMatches(rows,preview);if(matches.length){$('[data-kakao-legacy-options]').innerHTML=matches.map(room=>`<label style="display:block"><input type="checkbox" data-kakao-link-room value="${esc(room)}" checked style="width:auto">${esc(room)}</label>`).join('');$('[data-kakao-legacy]').hidden=false;$('[data-kakao-save]').disabled=true;$('[data-kakao-preview-status]').textContent='기존 파일명 방과의 연결 여부를 선택하세요. 아직 새 대화를 추가하지 않았습니다.'}else await storePreview()}}else{$('[data-kakao-preview-status]').textContent='파일의 방 이름을 확인하지 못했습니다. 기존 업무방 이름을 입력한 뒤 미리보기·보관을 눌러주세요.'}}catch(error){$('[data-kakao-preview-status]').textContent='업로드 실패 · '+error.message}finally{uploadBusy=false;e.target.disabled=false;e.target.value=''}};
$('[data-kakao-room]').addEventListener('input',()=>{manualRoom=$('[data-kakao-room]').value.trim();invalidate()});$('[data-kakao-raw]').addEventListener('input',()=>{$('[data-kakao-raw]').value=sourceText});
$('[data-kakao-preview]').onclick=()=>{const room=$('[data-kakao-room]').value.trim();if(!room&&!sourceMessages){$('[data-kakao-preview-status]').textContent='업무방 이름을 입력하세요.';return}preview=sourceMessages?sourceMessages.map(x=>({...x})):parse(sourceText,room);$('[data-kakao-preview-text]').textContent=preview.slice(0,10).map(x=>[x.date,x.time,x.author,x.text].join(' · ')).join('\n\n');$('[data-kakao-preview-status]').textContent=preview.length+'건 · 처음 10건을 표시합니다. 원문 날짜·작성자를 확인하세요.';$('[data-kakao-save]').disabled=!preview.length};
$('[data-kakao-link-rooms]').onclick=async()=>{const button=$('[data-kakao-link-rooms]');button.disabled=true;try{for(const box of host.querySelectorAll('[data-kakao-link-room]:checked'))await linkRoom(scope,box.value,preview[0].room);$('[data-kakao-legacy]').hidden=true;await storePreview()}catch(e){$('[data-kakao-preview-status]').textContent='방 연결 실패: '+e.message}finally{button.disabled=false}};
$('[data-kakao-separate]').onclick=async()=>{$('[data-kakao-legacy]').hidden=true;await storePreview()};
$('[data-kakao-save]').onclick=storePreview;
$('[data-kakao-refresh]').onclick=async()=>{
 const button=$('[data-kakao-refresh]');
 button.disabled=true;button.textContent='새 대화 확인 중…';
 try{
  if(startCloudSync)await startCloudSync(true);else await refresh();
 }catch(error){status('새로고침 실패 · '+error.message);}
 finally{button.disabled=false;button.textContent='카톡 내용 새로고침';}
};

$('[data-kakao-completed]').onclick=()=>{
 completedOnly=!completedOnly;
 const button=$('[data-kakao-completed]');
 button.setAttribute('aria-pressed',String(completedOnly));
 button.textContent=completedOnly?'미완료 대화로 돌아가기':'입력완료만 보기';
 page=0;draw();
};
$('[data-kakao-find]').onclick=()=>{page=0;draw()};$('[data-kakao-query]').onkeydown=e=>{if(e.key==='Enter'){page=0;draw()}};$('[data-kakao-author-filter]').onchange=()=>{page=0;draw()};$('[data-kakao-room-filter]').onchange=()=>{page=0;draw()};$('[data-kakao-prev]').onclick=()=>{draw(null,-1)};$('[data-kakao-next]').onclick=()=>{draw(null,1)};$('[data-kakao-backup]').onclick=()=>{const blob=new Blob([JSON.stringify({format:'landmaker-kakao-backup-v1',exportedAt:new Date().toISOString(),messages:rows})],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='landmaker-kakao-backup-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
$('[data-kakao-live-enable]').onclick=async()=>{
 $('[data-kakao-live-enable]').disabled=true;
 await mountLiveLink(host,scope,cloud,async(items)=>{
 const keyed=await kakaoSharedRows(items),existing=new Map(rows.map(x=>[x.id,x]));
 items.forEach((item,i)=>existing.set(item.id,{...item,...(cloud?{cloudId:keyed[i].id}:{})}));
 rows=[...existing.values()];draw();
 });
};
let startCloudSync;
if(cloud){
 const publish=$('[data-cloud-publish]'),reload=$('[data-cloud-reload]');
 let inFlight=null,migrated=false;
 const current=()=>active()&&host.querySelector('[data-cloud-publish]')===publish;
 async function sync(force=false){
  if(inFlight){await inFlight;if(!force)return;}
  if(!current())return false;
  if(inFlight)return sync(force);
  publish.disabled=true;reload.disabled=true;
  inFlight=(async()=>{
   try{
    await refresh();
    if(!migrated||localDirty)await migrate();
    migrated=true;localDirty=false;
    if(current()){
     if(!force&&host.querySelector('[data-kakao-results]').contains(document.activeElement))return true;
     const receipt=$('[data-kakao-receipt]');
     if(receipt.textContent.includes('공용 저장 대기 중'))receipt.textContent='공용 저장 완료 · 다른 PC에서 조회할 수 있습니다.';
    }
    return true;
   }catch(error){
    if(current()){
     try{await refresh();}catch{}
     cloudStatus('공용 저장 대기 중 · 자동 재시도 · '+error.message);
    }
    return false;
   }
  })();
  try{return await inFlight;}
  finally{inFlight=null;publish.disabled=false;reload.disabled=false;}
 }
 async function migrate(){
   const local=await list(scope);
   if(!local.length)return;
   cloudStatus('대화 목록 표시 완료 · 이 PC의 저장 기록 확인 중');
   const keyed=await kakaoSharedRows(local);
   const known=new Set(rows.map(row=>row.cloudId).filter(Boolean));
   await cloud.write('messages',keyed.filter(row=>!known.has(row.id)));
   const ids=new Map(local.map((row,i)=>[row.id,keyed[i].id]));for(const row of rows)if(ids.has(row.id))row.cloudId=ids.get(row.id);
   const memos=keyed.flatMap((row,i)=>{if(!photoMessage(local[i].text))return [];const memo=localStorage.getItem(photoMemoKey(local[i].id));return memo?[{message_id:row.id,memo}]:[];});
   await cloud.write('memos',memos);
   if(!migrated){
    const oldChecks=new Set(JSON.parse(localStorage.getItem(checkedKey)||'[]'));
    const value=JSON.parse(localStorage.getItem(bookmarkKey)||'null'),oldBookmarks=Array.isArray(value)?value:value?[value]:[];
    const marks=keyed.flatMap((row,i)=>[
     ...(canMark&&oldChecks.has(local[i].id)?[{message_id:row.id,kind:'checked',enabled:true}]:[])
    ]);
    await cloud.write('marks',marks);
    await cloud.write('bookmarks',keyed.filter((row,i)=>oldBookmarks.some(b=>sameMark(local[i],b))).map(row=>({message_id:row.id,enabled:true})));
    await refreshMarks();
   }
 }
 reload.onclick=()=>sync(true);
 publish.onclick=()=>{migrated=false;return sync();};
 startCloudSync=sync;
 const online=()=>{void publishPending().catch(error=>cloudStatus('공용 저장 재시도 대기 · '+error.message));void refreshMarks();void refreshDelta().catch(error=>cloudStatus('새 대화 수신 실패 · 자동 재시도 · '+error.message));void sync(true)};
 const focus=()=>{if(!document.hidden)online();};
 window.addEventListener('focus',focus);document.addEventListener('visibilitychange',focus);
 const markTimer=setInterval(()=>{if(!current()){clearInterval(markTimer);window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',focus);return}if(!document.hidden)void refreshMarks();},30000);
 void refreshMarks();
 window.addEventListener('online',online);
 const timer=setInterval(()=>{
  if(!current()){clearInterval(timer);window.removeEventListener('online',online);return;}
  if(document.hidden)return;
  online();
 },20000);
}

try{
 status('저장된 대화를 불러오는 중…');
 const savedRows=await list(scope);
 rows=savedRows;draw();if(cloud){try{const pending=await sharedCache(scope+'/outbox');for(const id of pending?.ids||[])pendingIds.add(id);void publishPending().catch(error=>cloudStatus('공용 저장 재시도 대기 · '+error.message));}catch{}try{const cached=await sharedCache(scope);if(cached?.rows&&Array.isArray(cached.rows)){rows=mergeKnownRows(scope,cached.rows,savedRows);messageCursor=String(cached.cursor||'0');messagesLoaded=true;draw();}}catch{}void refreshDelta().catch(error=>cloudStatus('새 대화 수신 실패 · 자동 재시도 · '+error.message));}
 if(cloud)cloudStatus('공용 대화 확인 중…');
 if(startCloudSync)void startCloudSync();else await refresh();const receipt=JSON.parse(localStorage.getItem('landmaker-kakao-receipt-'+scope)||'null');if(receipt)$('[data-kakao-receipt]').textContent=receipt.message}catch(e){status('카톡 보관함 열기 실패: '+e.message)}
}
const api={mergeKnownRows,readUploadFile,parse,normal,timeKey,view,kakaoCloud,list,put,detectRoom,signature,linkRoom,legacyMatches};if(typeof module!=='undefined'&&module.exports)module.exports=api;if(root)root.LMKakaoArchive=api;
})(typeof window==='undefined'?null:window);

