const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {webcrypto}=require('node:crypto');
const {JSDOM}=require('jsdom');
const {indexedDB}=require('fake-indexeddb');
const api=require('../pc-kakao/archive.js');
const pc='광장/지인 님과 카카오톡 대화\r--------------- 2026년 12월 1일 화요일 ---------------\r[이보배] [오후 1:00] 첫 대화\r이어지는 설명';
test('TXT encodings and CR-only room headers',async()=>{
 const sample=pc+'\r[윤혜성] [오후 1:01] 두 번째 대화';
 for(const bytes of [Buffer.from(sample,'utf8'),Buffer.concat([Buffer.from([255,254]),Buffer.from(sample,'utf16le')]),Buffer.concat([Buffer.from([254,255]),Buffer.from(sample,'utf16le').swap16()])]){
  const text=await api.readUploadFile({arrayBuffer:async()=>Uint8Array.from(bytes).buffer});
  assert.equal(api.detectRoom(text),'광장/지인');
  assert.equal(api.parse(text,'광장/지인').length,2);
  assert.match(api.parse(text,'광장/지인')[0].text,/이어지는 설명/);
 }
 assert.equal(await api.readUploadFile({arrayBuffer:async()=>Uint8Array.from([0xb0,0xa1]).buffer}),'가');
 await assert.rejects(api.readUploadFile({arrayBuffer:async()=>new ArrayBuffer(0)}),/빈 파일/);
 await assert.rejects(api.readUploadFile({arrayBuffer:async()=>Uint8Array.from([255]).buffer}),/인코딩/);
});
test('manual uploads repeat safely, reveal new rows and preserve checks/bookmarks',async()=>{
 const w=new JSDOM('<main></main>',{url:'https://landmaker.test',runScripts:'outside-only'}).window;
 Object.assign(w,{indexedDB,TextEncoder,TextDecoder});
 Object.defineProperty(w,'crypto',{value:webcrypto});
 w.eval(fs.readFileSync('pc-kakao/archive.js','utf8'));
 const host=w.document.querySelector('main');
 try{
  await w.LMKakaoArchive.view(host,'manual-upload-test');
  assert.equal(host.querySelector('[data-live-connect]'),null,'no automatic file polling on open');
  assert.equal(host.textContent.includes('설치파일 받기'),false);
  const upload=async(text,name='KakaoTalk_20261201_1600_group.txt')=>{
   const target={files:[{name,size:Buffer.byteLength(text),arrayBuffer:async()=>Uint8Array.from(Buffer.from(text)).buffer}],disabled:false,value:'selected'};
   await host.querySelector('[data-kakao-file]').onchange({target});
   assert.equal(target.value,'','same file can be selected again');
   assert.equal(target.disabled,false);
  };
  await upload(pc);
  const old=(await w.LMKakaoArchive.list('manual-upload-test'))[0];
  assert.equal(old.room,'광장/지인');
  const check=host.querySelector('[data-kakao-checked]');check.checked=true;
  await host.querySelector('[data-kakao-results]').onchange({target:check});
  host.querySelector('[data-kakao-query]').value='첫 대화';host.querySelector('[data-kakao-find]').click();
  await host.querySelector('[data-kakao-mark]').onclick();
  host.querySelector('[data-kakao-query]').value='찾을 수 없는 검색';
  host.querySelector('[data-kakao-completed]').click();
  const extended=pc+'\r[윤혜성] [오후 1:01] 새 대화';
  await upload(extended,'다른 파일이름.txt');
  assert.equal(host.querySelector('[data-kakao-query]').value,'');
  assert.equal(host.querySelector('[data-kakao-completed]').getAttribute('aria-pressed'),'false');
  assert.match(host.querySelector('[data-kakao-results]').textContent,/새 대화/);
  assert.match(host.querySelector('[data-kakao-receipt]').textContent,/신규 1건/);
  await upload(extended);
  assert.equal((await w.LMKakaoArchive.list('manual-upload-test')).length,2);
  assert.match(host.querySelector('[data-kakao-receipt]').textContent,/신규 0건.*중복 제외 2건/);
  assert.ok(JSON.parse(w.localStorage.getItem('landmaker-kakao-checked-manual-upload-test')).includes(old.id));
  assert.equal(host.querySelector('[data-kakao-bookmark-select]').options.length,1);
  assert.notEqual(host.querySelector('[data-kakao-bookmark-select]').textContent,'저장한 북마크 없음');
 }finally{w.close();}
});

test('shared-only history is deduplicated and remains visible when new local rows arrive',async()=>{
 const scope='shared-history-test';
 global.indexedDB=indexedDB;
 const base={room:'공유방',date:'2026-12-01',time:'오후 1:00',author:'직원',text:'같은 글'};
 const shared=[{...base,id:'shared-a',cloudId:'shared-a'},{...base,id:'shared-b',cloudId:'shared-b'}];
 const fresh={...base,text:'새 글'};
 const result=await api.put(scope,[base,base,fresh],shared);
 assert.equal(result.newCount,1);
 assert.equal(result.duplicateCount,2);
 const combined=api.mergeKnownRows(scope,shared,await api.list(scope));
 assert.equal(combined.length,3);
 assert.equal(combined[0].id,'shared-a');
 assert.equal(combined[1].id,'shared-b');
 const again=await api.put(scope,[base,base,fresh],combined);
 assert.equal(again.newCount,0);
 assert.equal(again.duplicateCount,3);
});
