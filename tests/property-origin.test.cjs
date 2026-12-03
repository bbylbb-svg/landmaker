const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');
const html=fs.readFileSync('index.html','utf8');
function setup(){
 const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'https://landmaker.test'});
 const w=dom.window;w.alert=message=>{throw Error(message)};w.confirm=()=>false;
 w.eval(`window.lmOfflineEditing=true;queueCloudSave=()=>Promise.resolve(true);lmRecordAudit=()=>{};
  db={customers:[],properties:[],records:[],schedules:[],transactions:[],ownership:[],quick:[],auditLog:[],propertyGroups:[]};`);
 return dom;
}
test('inline scripts parse and listing forms preserve origin and safe source history',()=>{
 for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))if(m[1].trim())new vm.Script(m[1]);
 const dom=setup(),w=dom.window;
 try{
  assert.equal(w.eval('lmListingOrigin(null)'),'unknown');
  w.eval("document.querySelector('#view').innerHTML=propertyForm()");
  assert.equal(w.document.querySelector('[name=listingOrigin]').value,'own');
  w.eval("document.querySelector('#view').innerHTML=propertyForm({id:'old'})");
  assert.equal(w.document.querySelector('[name=listingOrigin]').value,'unknown');
  w.eval(`window.previous={id:'ad',type:'매매',listingOrigin:'external',listingAgency:'광고중개사',listingAdUrl:'https://fin.land.naver.com/articles/123',listingOriginHistory:[{from:'unknown',to:'external'}]};
   document.querySelector('#view').innerHTML=propertyForm(window.previous);`);
  const form=w.document.querySelector('#propertyForm');
  assert.equal(form.elements.listingOrigin.value,'external');
  assert.equal(form.elements.listingAgency.value,'광고중개사');
  form.elements.listingOrigin.value='own';
  w.eval(`window.updated=formObj(document.querySelector('#propertyForm'));lmPrepareOwnerSave(document.querySelector('#propertyForm'),window.updated,window.previous)`);
  assert.equal(w.updated.listingOriginHistory.length,2);
  assert.equal(w.updated.listingOriginHistory[1].from,'external');
  assert.equal(w.updated.listingOriginHistory[1].to,'own');
  assert.equal(w.updated.listingAgency,'광고중개사');
  assert.equal(w.previous.listingOriginHistory.length,1);
  w.bad={listingOrigin:'external',listingAdUrl:'javascript:alert(1)'};
  assert.throws(()=>w.eval('lmRecordListingOrigin(window.bad,{})'),/http/);
  assert.equal(new w.DOMParser().parseFromString(w.eval('lmListingSourceSummary(window.bad)'),'text/html').querySelector('a'),null);
  w.eval("window.external={type:'매매',listingOrigin:'external',landOwners:[{name:'광고 소유주',personCode:'P1'}],buildingOwners:[]};lmSyncSaleOwnerCustomers(window.external)");
  assert.equal(w.eval('db.customers.length'),0);
  w.eval("window.external.listingOrigin='own';lmSyncSaleOwnerCustomers(window.external)");
  assert.equal(w.eval('db.customers.length'),1);
 }finally{w.close();}
});
test('sale and lease lists show all origins, filter them, and preserve Access source on edit',async()=>{
 const dom=setup(),w=dom.window;
 try{
  w.eval(`db.properties=[
   {id:'own',title:'OWN',listingOrigin:'own',type:'매매·임대',saleStatus:'진행중',leaseStatus:'진행중',parcels:[{dong:'테스트동',main:'1'}]},
   {id:'external',title:'EXTERNAL',listingOrigin:'external',listingAgency:'타사중개사',type:'매매·임대',saleStatus:'진행중',leaseStatus:'진행중',parcels:[{dong:'테스트동',main:'2'}]},
   {id:'legacy',title:'LEGACY',type:'매매·임대',saleStatus:'진행중',leaseStatus:'진행중',parcels:[{dong:'테스트동',main:'3'}]}
  ];
  Object.assign(lmPropertyMemory,{rows:[
   {id:'raw-ad',source_table:'기본자료',source_row_number:1,original_data:{'매물출처':'타사 광고','광고중개사':'AccessAd','구분':'매매·임대','처리':'진행중','지역':'테스트동','번지':'4'}},
   {id:'raw-old',source_table:'기본자료',source_row_number:2,original_data:{'구분':'매매·임대','처리':'진행중','지역':'테스트동','번지':'5'}}
  ],fields:['구분','처리','지역','번지'],finished:true,promise:null,error:''});
  lmNewPropertyCache=[];
  archiveAPI=async(table,query,method,body)=>{
   if(table==='lm_access_property_edits'&&method==='POST'){window.accessSaved=body;return []}
   return [];
  };`);
  for(const mode of ['sale','lease']){
   w.mode=mode;w.eval('propertyListView(window.mode)');
   await new Promise(r=>setTimeout(r,30));
   const body=w.document.querySelector('#lmRawRows');
   assert.equal(body.querySelectorAll('tr').length,5);
   const filter=w.document.querySelector('#lmRawOrigin');
   for(const [origin,count] of [['own',1],['external',2],['unknown',2]]){
    filter.value=origin;filter.dispatchEvent(new w.Event('change'));
    assert.equal(body.querySelectorAll('tr').length,count,mode+' '+origin);
    assert.equal(body.querySelectorAll('[data-listing-origin="'+origin+'"]').length,count);
   }
   w.document.querySelector('#lmRawReset').click();
   assert.equal(body.querySelectorAll('tr').length,5);
  }
  const raw=[...w.document.querySelectorAll('#lmRawRows tr')].find(row=>row.textContent.includes('AccessAd'));
  raw.click();
  const select=w.document.querySelector('[data-lm-key="매물출처"]');
  assert.equal(select.value,'타사 광고');
  select.value='우리 매물';
  await w.document.querySelector('#lmAccessSave').onclick();
  assert.equal(w.accessSaved.edited_data['매물출처'],'우리 매물');
  assert.equal(w.accessSaved.edited_data['광고중개사'],'AccessAd');
  assert.equal(w.accessSaved.edited_data['출처변경이력'][0].from,'external');
  assert.equal(w.eval("lmPropertyMemory.rows.find(row=>row.id==='raw-ad').original_data['매물출처']"),'타사 광고');
 }finally{w.close();}
});
