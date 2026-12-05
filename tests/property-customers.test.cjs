const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const html=require('node:fs').readFileSync('index.html','utf8');
function setup(){
 const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'https://landmaker.test'}),w=dom.window;
 w.confirm=()=>false;
 w.eval(`db={customers:[{id:'a',name:'이보배',phone:'010-1111-2222'},{id:'b',name:'김하영',phone:'010-3333-4444',companyName:'광장회사'},{id:'c',name:'<img src=x>',phone:'010-5555-6666'}],properties:[],records:[],schedules:[],transactions:[],ownership:[],quick:[],auditLog:[],propertyGroups:[]};`);
 return dom;
}
test('search, check multiple across queries, save and reopen, uncheck all',()=>{
 const dom=setup(),w=dom.window;
 try{
 w.eval(`document.querySelector('#view').innerHTML=propertyForm({customerId:'a'});bindOwners();`);
 const f=w.document.querySelector('#propertyForm'),search=f.querySelector('[data-property-customer-search]');
 assert.equal(f.querySelector('[data-property-customer="a"]').checked,true);
 search.value='33334444';search.dispatchEvent(new w.Event('input',{bubbles:true}));
 f.querySelector('[data-property-customer="b"]').click();
 search.value='5555';search.dispatchEvent(new w.Event('input'));f.querySelector('[data-property-customer="c"]').click();
 assert.equal(f.querySelectorAll('[data-property-customer-selected] input:checked').length,3);
 assert.equal(f.querySelector('img[src=x]'),null);
 w.eval(`window.saved={};lmPrepareOwnerSave(document.querySelector('#propertyForm'),saved,null)`);
 assert.deepEqual(Array.from(w.saved.customerIds),['a','b','c']);assert.equal(w.saved.customerId,'a');
 w.eval(`document.querySelector('#view').innerHTML=propertyForm(saved);bindOwners()`);
 const reopened=w.document.querySelector('#propertyForm');
 assert.equal(reopened.querySelectorAll('[data-property-customer-selected] input:checked').length,3);
 for(const checkbox of [...reopened.querySelectorAll('[data-property-customer-selected] input')]){
 reopened.querySelector('[data-property-customer="'+checkbox.dataset.propertyCustomer+'"]').click();
 }
 w.eval(`lmReadPropertyCustomers(document.querySelector('#propertyForm'),saved)`);
 assert.deepEqual(Array.from(w.saved.customerIds),[]);assert.equal(w.saved.customerId,'');
 }finally{w.close()}
});
test('company search and draft restoration refresh the visible selection without dropping unknown links',()=>{
 const dom=setup(),w=dom.window;
 try{
 w.eval(`document.querySelector('#view').innerHTML=propertyForm({customerIds:['missing','a']});bindOwners();`);
 const f=w.document.querySelector('#propertyForm'),search=f.querySelector('[data-property-customer-search]');
 search.value='광장회사';search.dispatchEvent(new w.Event('input'));
 assert(f.querySelector('[data-property-customer="b"]'));
 assert.match(f.querySelector('[data-property-customer-selected]').textContent,/정보 확인 필요/);
 f.elements.customerIds.value='["b","a"]';f._refreshPropertyCustomers();
 assert.equal(f.querySelectorAll('[data-property-customer-selected] input:checked').length,2);
 w.eval(`window.saved={};lmReadPropertyCustomers(document.querySelector('#propertyForm'),saved);db.properties=[{id:'p',...saved}];`);
 assert.equal(w.eval("db.properties.filter(p=>lmPropertyCustomerIds(p).includes('a')).length"),1);
 assert.equal(w.eval("lmPropertyCustomerNames(db.properties[0])"),'김하영, 이보배');
 }finally{w.close()}
});
