const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom'),vm=require('node:vm');
const html=fs.readFileSync(__dirname+'/../index.html','utf8');
test('property save bar exposes MYBOX ledger and photo connections and prevents connecting unsaved forms',async()=>{
 const bar=html.match(/function propertyForm\(p=\{\}\)\{return `<form id="propertyForm">([\s\S]*?)<p data-property-save-error/)[1];
 const keyword=new Function('window','p',html.match(/function lmMyboxPropertyKeyword\(p\)\{([\s\S]*?)\}\nfunction propertyForm/)[1]);
 const windowModel={LMMyboxModel:require('./model.js')};
 assert.equal(keyword(windowModel,{title:'방산동 779-69',dong:'방산동',main:'721',sub:'73'}),'방산동 779-69');
 const render=(p,esc,audit)=>new Function('p','esc','lmAuditButton','lmMyboxPropertyKeyword','return `'+bar+'`')(p,esc,audit,p=>keyword(windowModel,p));
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const saved=render({id:'property-1',dong:'방산동',main:'779',sub:'69'},esc,()=>''),empty=render({},esc,()=>''),dom=new JSDOM('<form id="propertyForm">'+saved+'<input name="id" value="property-1"></form>',{url:'https://landmaker.test',runScripts:'outside-only'}),w=dom.window;
 try{
  const buttons=w.document.querySelectorAll('[data-mybox-property]');assert.equal(buttons.length,2);assert.equal(buttons[0].textContent,'MYBOX 물건장 보기');assert.equal(buttons[1].textContent,'MYBOX 물건사진 보기');
  for(const b of buttons){assert.equal(b.dataset.myboxProperty,'workspace:property-1');assert.equal(b.dataset.myboxKeyword,'방산동 779-69');assert.equal(b.disabled,false);}
  w.LMDocuments={DocumentClient:class{},mount(){}};w.LM_PHOTO_CONFIG={endpoint:'https://test.invalid/landmaker-photos'};w.IntersectionObserver=class{observe(){}unobserve(){}};
  w.eval(fs.readFileSync(__dirname+'/../ui/property-sheet.js','utf8'));w.eval(fs.readFileSync(__dirname+'/../document-ui/integration.js','utf8'));await new Promise(r=>setTimeout(r,100));
  assert.equal(w.document.querySelector('.lm-property-savebar [data-lm-sheet]'),null);assert.equal(w.document.querySelector('.lm-property-savebar [data-lm-docs]'),null);assert.equal(w.document.querySelectorAll('[data-mybox-property]').length,2);
  w.document.body.innerHTML='<form>'+empty+'</form>';assert([...w.document.querySelectorAll('[data-mybox-property]')].every(b=>b.disabled));
 }finally{w.close()}
});
test('all inline application scripts compile after save bar integration',()=>{for(const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)){if(match[1].trim())new vm.Script(match[1]);}});
