const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');
const html=fs.readFileSync('index.html','utf8');
function setup(){
 const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'https://landmaker.test'});
 const w=dom.window;w.alert=msg=>{throw Error(msg)};w.confirm=()=>false;
 w.eval(`window.lmOfflineEditing=true;queueCloudSave=()=>Promise.resolve(true);lmRecordAudit=()=>{};
 db={customers:[{id:'c1',name:'첫 고객',contacts:[{id:'contact',name:'공장장'}]},{id:'c2',name:'둘째 고객'}],
 properties:[{id:'p1',title:'첫 매물',parcels:[{dong:'테스트동',main:'1'}]},{id:'p2',title:'둘째 매물',parcels:[{dong:'테스트동',main:'2'}]}],records:[
 {id:'new',customerId:'c1',contactId:'contact',date:'2026-12-04',createdAt:'2026-12-04T02:00:00Z',staff:'이보배',content:'여러 매물 상담',propertyIds:['p1','p2'],propertyBriefings:[{propertyId:'p1',briefed:true,amount:'10억원',reaction:'관심 있음'},{propertyId:'p2',briefed:true,amount:'30억원',reaction:'다른 매물 반응'}]},
 {id:'legacy',customerId:'c2',date:'2026-12-02',staff:'윤혜성',content:'이전 상담',propertyId:'p1'},
 {id:'unchecked',customerId:'c1',date:'2026-12-03',staff:'김하영',content:'연결 상담',propertyIds:['p1'],propertyBriefings:[{propertyId:'p1',briefed:false,amount:'협의',reaction:'<img src=x onerror=alert(1)>'}]},
 {id:'orphan',customerId:'c1',date:'2026-12-04',propertyIds:[],propertyBriefings:[{propertyId:'p1',briefed:true,amount:'999억'}]},
 {id:'missing',customerId:'deleted',date:'2026-12-01',staff:'백지인',content:'고객 정보 없음',propertyId:'p1'}
 ],schedules:[],transactions:[],ownership:[],quick:[],auditLog:[],propertyGroups:[]};`);
 return dom;
}
test('property briefing summary uses exact links and per-property amounts without changing records',()=>{
 for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))if(m[1].trim())new vm.Script(m[1]);
 const dom=setup(),w=dom.window;
 try{
  const before=w.eval('JSON.stringify(db)');
  const rows=w.eval("lmPropertyBriefingRows('p1')");
  assert.deepEqual(Array.from(rows,row=>row.recordId),['new','unchecked','legacy','missing']);
  assert.equal(rows[0].amount,'10억원');
  assert.equal(rows[0].reaction,'관심 있음');
  assert.equal(rows[0].contactName,'공장장');
  assert.equal(rows[2].briefed,false);
  assert.equal(w.eval("lmPropertyBriefingRows('p2')[0].amount"),'30억원');
  w.eval("document.querySelector('#view').innerHTML=propertyForm(db.properties[0])");
  const section=w.document.querySelector('[data-property-briefings]');
  assert(section);assert.equal(section.closest('form'),null);
  assert.equal(section.querySelectorAll('[data-property-briefing-row]').length,4);
  assert.equal(section.querySelector('img'),null);
  assert.match(section.textContent,/고객 정보 확인 필요/);
  assert.equal(section.textContent.includes('30억원'),false);
  assert.equal(w.eval('JSON.stringify(db)'),before);
 }finally{w.close()}
});
test('property briefing filters and customer navigation retain the property draft',()=>{
 const dom=setup(),w=dom.window;
 try{
  w.eval("document.querySelector('#view').innerHTML=propertyForm(db.properties[0])");
  const form=w.document.querySelector('#propertyForm');
  form.elements.title.value='아직 저장하지 않은 매물명';
  const section=w.document.querySelector('[data-property-briefings]');
  const only=section.querySelector('[data-property-briefing-completed]');
  only.checked=true;only.dispatchEvent(new w.Event('change',{bubbles:true}));
  assert.equal(section.querySelectorAll('[data-property-briefing-row]').length,1);
  only.checked=false;only.dispatchEvent(new w.Event('change',{bubbles:true}));
  const staff=section.querySelector('[data-property-briefing-staff]');
  staff.value='윤혜성';staff.dispatchEvent(new w.Event('change',{bubbles:true}));
  assert.equal(section.querySelectorAll('[data-property-briefing-row]').length,1);
  assert.match(section.textContent,/둘째 고객/);
  staff.value='';staff.dispatchEvent(new w.Event('change',{bubbles:true}));
  section.querySelector('[data-property-briefing-record="new"]').click();
  assert.match(w.document.querySelector('#detail .sidehead h2').textContent,/첫 고객/);
  assert.equal(w.document.activeElement.dataset.recordId,'new');
  assert.equal(form.elements.title.value,'아직 저장하지 않은 매물명');
 }finally{w.close()}
});
test('side detail and imported Access property also show linked history',async()=>{
 const dom=setup(),w=dom.window;
 try{
  w.eval("openProperty('p1')");
  assert.equal(w.document.querySelector('#detail [data-property-briefings]').dataset.propertyBriefings,'p1');
  w.eval(`db.records.push({id:'raw-record',customerId:'c2',date:'2026-12-04',staff:'이보배',content:'Access 매물 상담',propertyId:'raw-id'});
   Object.assign(lmPropertyMemory,{rows:[{id:'raw-id',source_table:'기본자료',source_row_number:1,original_data:{'지역':'테스트동','번지':'8','내용':'RAW-FIXTURE'}}],fields:['지역','번지','내용'],finished:true,promise:null,error:''});
   lmNewPropertyCache=[];archiveAPI=async()=>[];propertyListView();`);
  await new Promise(r=>setTimeout(r,30));
  const row=[...w.document.querySelectorAll('#lmRawRows tr')].find(el=>el.textContent.includes('RAW-FIXTURE'));
  assert(row);row.click();
  const section=w.document.querySelector('#lmRecordPopup [data-property-briefings="raw-id"]');
  assert(section);assert.match(section.textContent,/둘째 고객/);
  assert.equal(section.querySelectorAll('[data-property-briefing-row]').length,1);
 }finally{w.close()}
});
test('long histories remain available with show more',()=>{
 const dom=setup(),w=dom.window;
 try{
  w.eval(`db.records=Array.from({length:61},(_,n)=>({id:'history-'+n,customerId:'c1',date:'2026-12-04',createdAt:String(n).padStart(3,'0'),propertyId:'p1',content:'상담'}));document.querySelector('#view').innerHTML=propertyForm(db.properties[0]);`);
  const section=w.document.querySelector('[data-property-briefings]');
  assert.equal(section.querySelectorAll('[data-property-briefing-row]').length,50);
  section.querySelector('[data-property-briefing-more]').click();
  assert.equal(section.querySelectorAll('[data-property-briefing-row]').length,61);
  assert.equal(section.querySelector('[data-property-briefing-more]').hidden,true);
 }finally{w.close()}
});
