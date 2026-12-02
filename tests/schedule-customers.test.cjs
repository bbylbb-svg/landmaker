const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');
const html=fs.readFileSync('index.html','utf8');
test('all inline application scripts remain valid JavaScript',()=>{
 for(const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)){
  if(match[1].trim())new vm.Script(match[1]);
 }
});
test('schedule customers add across searches, save/reopen, remove and preserve legacy links',async()=>{
 const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'https://landmaker.test'});
 const w=dom.window;
 w.alert=message=>{throw Error(message)};
 w.confirm=()=>false;
 try{
  w.eval(`window.lmOfflineEditing=true;queueCloudSave=()=>Promise.resolve(true);lmRecordAudit=()=>{};render=()=>calendarView();lmOpenWorkPopup=()=>{};
   db={customers:[{id:'a',name:'이종윤',phone:'010-1111-2222',personCode:'P001'},{id:'b',name:'김고객',phone:'010-3333-4444'},{id:'c',name:'<script>고객</script>',mobile:'010-5555-6666'}],properties:[],records:[],schedules:[],transactions:[],ownership:[],quick:[],auditLog:[],propertyGroups:[]};
   month='2026-12';day='2026-12-02';calendarView();`);
  let form=w.document.querySelector('#scheduleForm');
  const pick=id=>{const select=form.querySelector('[data-schedule-customer-results]');select.value=id;select.dispatchEvent(new w.Event('change',{bubbles:true}));};
  const search=q=>{const input=form.querySelector('[data-schedule-customer-search]');input.value=q;input.dispatchEvent(new w.Event('input',{bubbles:true}));};
  search('11112222');pick('a');
  search('김고객');pick('b');
  assert.deepEqual(Array.from(form._getScheduleCustomerIds()),['a','b']);
  assert.equal(form.querySelectorAll('[data-schedule-customer-remove]').length,2);
  search('검색 결과 없음');
  assert.deepEqual(Array.from(form._getScheduleCustomerIds()),['a','b']);
  form.elements.content.value='두 고객 계약';
  form.elements.date.value='2026-12-02';form.elements.endDate.value='2026-12-02';
  form.onsubmit({preventDefault(){},target:form});
  let saved=w.eval('db.schedules[0]');
  assert.deepEqual(Array.from(saved.customerIds),['a','b']);
  assert.equal(saved.customerId,'a');
  w.scheduleId=saved.id;
  w.eval('openSchedule(window.scheduleId)');
  form=w.document.querySelector('#scheduleForm');
  assert.deepEqual(Array.from(form._getScheduleCustomerIds()),['a','b']);
  form.querySelector('[data-schedule-customer-remove="a"]').click();
  assert.deepEqual(Array.from(form._getScheduleCustomerIds()),['b']);
  form.onsubmit({preventDefault(){},target:form});
  saved=w.eval('db.schedules[0]');
  assert.deepEqual(Array.from(saved.customerIds),['b']);assert.equal(saved.customerId,'b');
  w.eval('openSchedule(window.scheduleId)');
  form=w.document.querySelector('#scheduleForm');
  form.querySelector('[data-schedule-customer-remove="b"]').click();
  form.onsubmit({preventDefault(){},target:form});
  saved=w.eval('db.schedules[0]');
  assert.deepEqual(Array.from(saved.customerIds),[]);assert.equal(saved.customerId,'');
  w.eval("db.schedules.push({id:'legacy',date:'2026-12-02',content:'기존 일정',customerId:'a',propertyId:'old-property'});openSchedule('legacy')");
  form=w.document.querySelector('#scheduleForm');
  assert.deepEqual(Array.from(form._getScheduleCustomerIds()),['a']);
  assert.equal(form.querySelector('[name=propertyId]').value,'old-property');
  form._selectScheduleCustomers(['a','a','missing']);
  assert.deepEqual(Array.from(form._getScheduleCustomerIds()),['a','missing']);
  assert.match(form.querySelector('[data-schedule-customers]').textContent,/정보 확인 필요/);
  form._selectScheduleCustomers(['c']);
  assert.equal(form.querySelector('[data-schedule-customers] script'),null);
  assert.match(form.querySelector('[data-schedule-customers]').textContent,/<script>고객<\/script>/);
  w.document.querySelector('#scheduleNew').click();
  assert.deepEqual(Array.from(form._getScheduleCustomerIds()),[]);
 }finally{w.close();}
});
