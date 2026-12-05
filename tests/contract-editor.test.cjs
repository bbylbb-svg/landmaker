const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const html=require('node:fs').readFileSync('index.html','utf8');
for(const [open,key] of [['lmOpenContractGuide','lm-contract-guides-v1'],['lmOpenContractNotes','lm-contract-notes-v1']])test(open+' adds categories and entries, edits, copies and reopens',async()=>{
 const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'https://landmaker.test'}),w=dom.window;
 try{
 w.confirm=()=>false;
 let copied='';Object.defineProperty(w.navigator,'clipboard',{value:{writeText:async text=>{copied=text}}});
 w.eval(open+'()');
 const field=name=>w.document.querySelector('[data-'+name+']');
 const initial=field('note').options.length;
 field('new-type').value='직접 추가 <법인>';
 field('add-type').click();
 assert.equal(field('type').value,'직접 추가 <법인>');
 field('title').value='맞춤 안내';field('body').value='준비물\n두 번째 줄 <img src=x>';
 field('save').click();const id=field('note').value;
 assert(id);assert.equal(JSON.parse(w.localStorage.getItem(key)).at(-1).body,'준비물\n두 번째 줄 <img src=x>');
 w.eval(open+'()');field('type').value='직접 추가 <법인>';field('type').dispatchEvent(new w.Event('change'));
 assert.equal(field('note').value,id);assert.equal(field('title').value,'맞춤 안내');
 field('body').value+='\n추가 수정';field('save').click();field('copy').click();await Promise.resolve();
 assert.equal(copied,'준비물\n두 번째 줄 <img src=x>\n추가 수정');
 field('new').click();assert.equal(field('title').value,'');assert.equal(field('body').value,'');
 field('title').value='미저장';field('type').selectedIndex=0;field('type').dispatchEvent(new w.Event('change'));
 assert.equal(field('type').value,'직접 추가 <법인>');assert.equal(field('title').value,'미저장');
 assert(initial>1);assert.equal(w.document.querySelector('img[src=x]'),null);
 }finally{w.close()}
});
test('existing notes and custom categories are retained; failed writes report failure',()=>{
 const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'https://landmaker.test'}),w=dom.window;
 try{
 w.localStorage.setItem('lm-contract-notes-v1',JSON.stringify([{id:'legacy',type:'예전 종류',title:'기존 제목',body:'기존 내용'}]));
 w.eval('lmOpenContractNotes()');const q=s=>w.document.querySelector(s);
 q('[data-type]').value='예전 종류';q('[data-type]').dispatchEvent(new w.Event('change'));
 assert.equal(q('[data-body]').value,'기존 내용');
 q('[data-body]').value='저장 실패 테스트';
 w.Storage.prototype.setItem=()=>{throw Error('quota')};q('[data-save]').click();
 assert.match(q('[data-status]').textContent,/저장하지 못/);
 assert.equal(JSON.parse(w.localStorage.getItem('lm-contract-notes-v1'))[0].body,'기존 내용');
 }finally{w.close()}
});
