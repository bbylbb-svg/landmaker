const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {webcrypto}=require('node:crypto');
const {JSDOM}=require('jsdom');
const {indexedDB}=require('fake-indexeddb');
test('live file tail uploads once, retries safely and keeps repeated identical messages',async()=>{
 const clone=global.structuredClone;
 global.structuredClone=(value,options)=>value?.handle?{...value}:clone(value,options);
 const w=new JSDOM('<main></main>',{url:'https://landmaker.test',runScripts:'outside-only'}).window;
 Object.assign(w,{indexedDB,TextEncoder,TextDecoder});
 Object.defineProperty(w,'crypto',{value:webcrypto});
 let text='',modified=1;
 const handle={name:'landmaker-kakao-live.jsonl',queryPermission:async()=> 'granted',isSameEntry:async other=>other===handle,getFile:async()=>{
  const bytes=new TextEncoder().encode(text);
  return {size:bytes.length,lastModified:modified,slice:(a,b)=>({arrayBuffer:async()=>bytes.slice(a,b).buffer})};
 }};
 w.showOpenFilePicker=async()=>[handle];
 w.eval(fs.readFileSync('pc-kakao/archive.js','utf8'));
 let rejectUpload=true;
 const shared=new Map();
 const cloud={list:async table=>table==='messages'?[...shared.values()]:[],write:async(table,rows)=>{
  if(table==='messages'){
   if(rejectUpload)throw Error('simulated network outage');
   for(const row of rows)shared.set(row.id,row);
  }
 }};
 const host=w.document.querySelector('main');
 try{
  await w.LMKakaoArchive.view(host,'이보배',null,cloud);
  await host.querySelector('[data-kakao-live-enable]').onclick();
  await new Promise(resolve=>setTimeout(resolve,80));
  const message={room:'시험 업무방',date:'2026-12-01',time:'오후 1:00',author:'직원',text:'같은 글'};
  text=[0,1].map(occurrence=>JSON.stringify({format:'landmaker-kakao-live-v1',message:{...message,occurrence}})).join('\n')+'\n';
  await host.querySelector('[data-live-connect]').onclick();
  assert.equal((await w.LMKakaoArchive.list('이보배')).length,2);
  assert.match(host.querySelector('[data-live-status]').textContent,/자동 반영 대기/);
  rejectUpload=false;
  await host.querySelector('[data-live-connect]').onclick();
  assert.equal(shared.size,2);
  assert.equal((await w.LMKakaoArchive.list('이보배')).length,2);
  const partial=JSON.stringify({format:'landmaker-kakao-live-v1',message:{...message,text:'새 글',occurrence:0}});
  text+=partial;modified++;
  await host.querySelector('[data-live-connect]').onclick();
  assert.equal(shared.size,2);
  text+='\n';modified++;
  await host.querySelector('[data-live-connect]').onclick();
  assert.equal(shared.size,3);
  assert.equal((await w.LMKakaoArchive.list('이보배')).length,3);
  await host.querySelector('[data-live-stop]').onclick();
  assert.match(host.querySelector('[data-live-status]').textContent,/연결 중지/);
 }finally{w.close();global.structuredClone=clone;}
});
