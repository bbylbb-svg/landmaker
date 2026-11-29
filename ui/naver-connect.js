/* Runs as a classic script alongside Landmaker's existing staff session. */
(function(){
 const endpoint='https://borshzgpwtuukryiotia.supabase.co/functions/v1/landmaker-naver-auth';
 async function call(action){
  await ensureFreshAuth();
  if(!authToken||!cloudReady)throw Error('먼저 랜드메이커 직원 로그인을 해주세요.');
  const r=await fetch(endpoint,{method:'POST',headers:{Authorization:'Bearer '+authToken,apikey:SB_KEY,'Content-Type':'application/json'},body:JSON.stringify({action})});
  const j=await r.json();if(!r.ok)throw Error(j.error||'네이버 연결 실패');return j;
 }
 function mount(){
  const agenda=document.getElementById('lmCalendarAgenda');
  if(!agenda||document.getElementById('lmNaverConnect'))return;
  const box=document.createElement('div');box.id='lmNaverConnect';box.style.cssText='margin-top:12px;padding:12px;border:1px solid #ddd;border-radius:8px';
  const button=document.createElement('button');button.type='button';button.textContent='네이버 계정 연결';
  const check=document.createElement('button');check.type='button';check.textContent='연결 상태 확인';check.style.marginLeft='8px';
  const status=document.createElement('p');status.textContent='계정 연결 후 대상 캘린더 확인이 필요합니다. 자동 전송은 아직 꺼져 있습니다.';
  check.onclick=async()=>{check.disabled=true;try{const j=await call('status');status.textContent=j.connected?(j.enabled?'자동 전송 연결됨':'네이버 계정 연결 완료 · 자동 전송은 아직 꺼져 있습니다.'):'아직 연결하지 않았습니다.';}catch(e){status.textContent=e.message;}finally{check.disabled=false;}};
  button.onclick=async()=>{button.disabled=true;try{status.textContent='네이버 연결 준비 중…';const j=await call('start');const dest=new URL(j.launchUrl);if(dest.origin!=='https://borshzgpwtuukryiotia.supabase.co'||dest.pathname!=='/functions/v1/landmaker-naver-auth')throw Error('연결 주소 오류');window.location.assign(dest.href);}catch(e){status.textContent=e.message;button.disabled=false;}};
  box.append(button,check,status);agenda.parentElement.append(box);
 }
 new MutationObserver(mount).observe(document.body,{childList:true,subtree:true});mount();
})();
