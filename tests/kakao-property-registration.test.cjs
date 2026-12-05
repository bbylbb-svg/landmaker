const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const html=require('node:fs').readFileSync('index.html','utf8');
test('Kakao new property opens the full registration without creating a partial property',()=>{
 const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'https://landmaker.test'}),w=dom.window;
 try{
 w.eval(`db={customers:[],properties:[],records:[],schedules:[],transactions:[],ownership:[],quick:[],auditLog:[],propertyGroups:[]};lmOpenKakaoRecord({id:'chat1',room:'광장/지인',author:'이보배',date:'2026-12-05',text:'은행동 367-8 <img src=x> 임대 문의'},'이보배');`);
 assert.equal(w.document.querySelector('[data-kakao-property-form]'),null);
 w.document.querySelector('[data-kakao-new-property]').click();
 const f=w.document.querySelector('#propertyForm');
 assert(f);assert.match(w.document.querySelector('#lmPropertyTitle').textContent,/새 매물 등록/);
 assert.equal(w.document.querySelector('#lmRecordPopup'),null);
 assert.equal(f.elements.staff.value,'이보배');
 assert.match(f.textContent,/은행동 367-8 <img src=x> 임대 문의/);
 assert.equal(f.querySelector('img[src="x"]'),null);
 assert.equal(w.eval('db.properties.length'),0);
 assert.equal(w.eval('tab'),'properties');
 }finally{w.close()}
});
