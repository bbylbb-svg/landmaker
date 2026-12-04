const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
test('calendar status loads automatically and accurately describes disabled or missing targets',async()=>{
 const dom=new JSDOM('<main><aside id="lmCalendarAgenda"></aside></main>',{url:'https://bbylbb-svg.github.io/landmaker/',runScripts:'outside-only'});
 const w=dom.window;let calls=0;
 let config={connected:true,calendarConfigured:true,enabled:true,lastSuccessAt:'2026-12-04T01:41:50Z',lastError:null,lastSent:2};
 w.eval("var authToken='fake',cloudReady=true,SB_KEY='fake';async function ensureFreshAuth(){}");
 w.fetch=async(url,options)=>{calls++;assert.equal(JSON.parse(options.body).action,'status');return {ok:true,json:async()=>config}};
 try{
  w.eval(fs.readFileSync('ui/naver-connect.js','utf8'));
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.equal(calls,1);
  const box=w.document.querySelector('#lmNaverConnect'),status=box.querySelector('[role=status]');
  assert.match(status.textContent,/자동 전송 켜짐/);
  assert.equal(box.querySelector('button').textContent,'네이버 계정 다시 연결');
  config={...config,calendarConfigured:false,enabled:false};
  await box.querySelectorAll('button')[1].onclick();
  assert.match(status.textContent,/대상 캘린더가 없어/);
  config={...config,calendarConfigured:true};
  await box.querySelectorAll('button')[1].onclick();
  assert.match(status.textContent,/자동 전송이 꺼져/);
  config={...config,enabled:true,lastError:'naver_reconnect_required'};
  await box.querySelectorAll('button')[1].onclick();
  assert.match(status.textContent,/인증 갱신/);
  assert.equal(w.document.querySelectorAll('#lmNaverConnect').length,1);
 }finally{w.close()}
});
