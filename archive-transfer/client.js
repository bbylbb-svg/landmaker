(function(root){'use strict';
const sources=new Set(['lm_import_rows','lm_onenote_pages','lm_kakao_shared_messages']);
const safeURL=value=>{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||!/(^|\.)(naver\.com|naver\.net|navercorp\.com|ncloud\.com|pstatic\.net)$/.test(u.hostname))throw Error('archive_host');return u.href;};
function createClient(config){
 const fetcher=config.fetcher||fetch,memory=new Map(),flights=new Map(),queryMemo=new Map();let catalog=null,catalogAt=0,catalogUser='',catalogFlight=null;
 const stats={myboxDownloads:0,myboxBytes:0,cacheHits:0,fallbacks:0};
 async function identity(){const token=await config.getToken(),user=config.getUser();if(!token||!user)throw Error('archive_auth');return {token,user};}
 const current=user=>config.getUser()===user;
 async function manifest(who,force=false){
  if(!force&&catalogUser===who.user&&Date.now()-catalogAt<60000&&catalog)return catalog;
  if(catalogFlight&&!force&&catalogUser===who.user)return catalogFlight;
  const task=(async()=>{const r=await fetcher(config.base()+'/rest/v1/lm_archive_catalog?select=table_name,version,blob_version,sha256,bytes,raw_bytes,row_count,cursor',{headers:{apikey:config.apiKey(),Authorization:'Bearer '+who.token},cache:'no-store',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('archive_manifest');const list=await r.json();if(!Array.isArray(list)||!current(who.user))throw Error('archive_session');catalog=list;catalogAt=Date.now();catalogUser=who.user;return list;})();catalogUser=who.user;catalogFlight=task;try{return await task}finally{if(catalogFlight===task)catalogFlight=null;}
 }
 async function read(table){
  if(!sources.has(table))return null;
  let who;try{who=await identity();}catch{stats.fallbacks++;return null;}
  const key='archive:'+who.user+':'+table;
  if(flights.has(key))return flights.get(key);
  const task=(async()=>{try{
   const meta=(await manifest(who)).find(x=>x.table_name===table);
   if(!meta?.sha256||!Number.isSafeInteger(meta.blob_version)||(table!=='lm_kakao_shared_messages'&&meta.version!==meta.blob_version))return null;
   const matches=x=>x&&x.version===meta.blob_version&&x.sha256===meta.sha256&&Array.isArray(x.rows)&&x.rows.length===meta.row_count;
   let cached=memory.get(key);if(!matches(cached))cached=await config.cache?.(key);
   if(matches(cached)){if(!current(who.user))throw Error('archive_session');memory.set(key,cached);stats.cacheHits++;return cached;}
   if(typeof DecompressionStream==='undefined')throw Error('archive_gzip');
   const r=await fetcher(config.base()+'/functions/v1/landmaker-storage',{method:'POST',headers:{Authorization:'Bearer '+who.token,'Content-Type':'application/json'},body:JSON.stringify({action:'archiveTicket',table,version:meta.blob_version}),cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(30000)});
   if(!r.ok)throw Error('archive_ticket');const ticket=await r.json();
   if(ticket.table!==table||ticket.version!==meta.blob_version||ticket.sha256!==meta.sha256||ticket.rows!==meta.row_count||ticket.bytes!==meta.bytes||ticket.expiresIn<=0||ticket.expiresIn>600)throw Error('archive_ticket');
   const response=await fetcher(safeURL(ticket.url),{credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(60000)});if(!response.ok)throw Error('archive_download');
   const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.length!==meta.bytes||bytes.length>32*1024*1024)throw Error('archive_size');
   const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');if(digest!==meta.sha256)throw Error('archive_digest');
   const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(),parts=[];let total=0;
   for(;;){const {value,done}=await reader.read();if(done)break;total+=value.length;if(total>128*1024*1024||total>meta.raw_bytes){await reader.cancel();throw Error('archive_size');}parts.push(value);}
   if(total!==meta.raw_bytes)throw Error('archive_size');
   const payload=JSON.parse(await new Blob(parts).text());if(payload.format!=='landmaker-archive-v1'||payload.table!==table||payload.version!==meta.blob_version||!Array.isArray(payload.rows)||payload.rows.length!==meta.row_count||payload.cursor!==meta.cursor)throw Error('archive_payload');
   const latest=(await manifest(await identity(),true)).find(x=>x.table_name===table);if(!current(who.user)||!latest||latest.blob_version!==meta.blob_version||(table!=='lm_kakao_shared_messages'&&latest.version!==meta.blob_version))throw Error('archive_changed');
   const result={version:meta.blob_version,sha256:meta.sha256,rows:payload.rows,cursor:payload.cursor};memory.set(key,result);await config.cache?.(key,result);stats.myboxDownloads++;stats.myboxBytes+=bytes.length;return result;
  }catch{stats.fallbacks++;return null;}})();flights.set(key,task);try{return await task}finally{flights.delete(key);}
 }
 async function query(table,params={},method='GET'){
  if(!sources.has(table)||table==='lm_kakao_shared_messages'||!['GET','HEAD'].includes(method)||!config.select)return null;
  if(String(params.select||'').includes('(')||Object.values(params).some(x=>typeof x==='string'&&(x.startsWith('cs.')||x.includes('.cs.'))))return null;
  const snapshot=await read(table);if(!snapshot)return null;
  try{const all={...params};delete all.limit;delete all.offset;const key=JSON.stringify([config.getUser(),table,snapshot.version,all]);let rows=queryMemo.get(key);if(!rows){rows=config.select(snapshot.rows,all,false);queryMemo.set(key,rows);if(queryMemo.size>16)queryMemo.delete(queryMemo.keys().next().value);}
   if(method==='HEAD')return rows.length;const offset=Math.max(0,Number(params.offset)||0),limit=params.limit==null?1000:Math.max(0,Number(params.limit)||0);return JSON.parse(JSON.stringify(rows.slice(offset,offset+limit)));
  }catch{return null;}
 }
 return {read,query,stats,invalidate(){catalogAt=0;queryMemo.clear();}};
}
root.LMArchive={createClient,sources};if(typeof module!=='undefined')module.exports=root.LMArchive;
})(globalThis);
