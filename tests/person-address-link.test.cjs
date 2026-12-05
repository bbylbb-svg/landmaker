const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const html=require('node:fs').readFileSync('index.html','utf8');
function setup(){const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'https://landmaker.test'}),w=dom.window;
 w.confirm=()=>false;w.eval(`db={customers:[{id:'a',name:'이보배',personCode:'P-one',address:'경기도 시흥시 과림동 1-2',phone:'010-1111-2222'}],properties:[],records:[],schedules:[],transactions:[],ownership:[],quick:[],auditLog:[],propertyGroups:[]};`);return dom}
function choose(w,root){
 const search=root.querySelector('input[type=search]');search.value='이보배';
 if(search.dataset.lmPersonSearch){search.dispatchEvent(new w.Event('input',{bubbles:true}));const select=root.querySelector('[name=ownerPersonCodeItem]');assert.match(select.textContent,/경기도 시흥시 과림동 1-2/);select.value='P-one';select.dispatchEvent(new w.Event('change',{bubbles:true}));}
 else{search.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));const result=root.querySelector('[data-person-code="P-one"]');assert.match(result.textContent,/경기도 시흥시 과림동 1-2/);result.click()}
}

test('linking an existing person fills the customer address with original spacing and persists in form values',()=>{const dom=setup(),w=dom.window;try{
 w.eval(`document.querySelector('#view').innerHTML=customerForm();bindPersonLookup(document.querySelector('#customerForm'));`);
 const f=w.document.querySelector('#customerForm');choose(w,f);
 assert.equal(f.elements.personCode.value,'P-one');assert.equal(f.elements.address.value,'경기도 시흥시 과림동 1-2');
 assert.equal(w.eval("formObj(document.querySelector('#customerForm')).address"),'경기도 시흥시 과림동 1-2');
 }finally{w.close()}});
test('owner linking fills only the selected owner row and keeps an entered address until explicitly applied',()=>{const dom=setup(),w=dom.window;try{
 w.eval(`document.querySelector('#view').innerHTML=propertyForm({landOwners:[{name:'이보배',address:'직접 입력한 주소'},{name:'다른 소유주',address:'다른 주소'}]});bindOwners();`);
 const rows=w.document.querySelectorAll('.ownerrow');choose(w,rows[0]);
 assert.equal(rows[0].querySelector('[name=ownerAddressItem]').value,'직접 입력한 주소');
 const apply=[...rows[0].querySelectorAll('button')].find(b=>b.textContent.includes('이 주소 적용'));assert(apply);apply.click();
 assert.equal(rows[0].querySelector('[name=ownerAddressItem]').value,'경기도 시흥시 과림동 1-2');
 assert.equal(rows[1].querySelector('[name=ownerAddressItem]').value,'다른 주소');
 }finally{w.close()}});
test('multiple stored addresses require choosing an address instead of guessing',()=>{const dom=setup(),w=dom.window;try{
 w.eval(`db.customers.push({id:'b',name:'이보배',personCode:'P-one',address:'서울시 강남구 3'});document.querySelector('#view').innerHTML=customerForm();bindPersonLookup(document.querySelector('#customerForm'));`);
 const f=w.document.querySelector('#customerForm');choose(w,f);assert.equal(f.elements.address.value,'');
 const apply=[...f.querySelectorAll('button')].filter(b=>b.textContent.includes('이 주소 적용'));assert.equal(apply.length,2);apply[1].click();assert.equal(f.elements.address.value,'서울시 강남구 3');
 }finally{w.close()}});
