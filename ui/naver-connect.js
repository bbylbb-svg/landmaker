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
  const status=document.createElement('p');status.setAttribute('role','status');status.textContent='네이버 자동 전송 상태 확인 중…';
  let checking=false;
  async function refreshStatus(){
   if(checking||!box.isConnected)return;
   checking=true;check.disabled=true;
   try{
    const j=await call('status');
    if(!box.isConnected)return;
    button.textContent=j.connected?'네이버 계정 다시 연결':'네이버 계정 연결';
    const recent=j.lastSuccessAt?' · 최근 확인 '+new Date(j.lastSuccessAt).toLocaleString('ko-KR'):'';
    if(!j.connected)status.textContent='네이버 계정 연결이 필요합니다.';
    else if(!j.calendarConfigured)status.textContent='네이버 계정은 연결됐지만 대상 캘린더가 없어 자동 전송할 수 없습니다.';
    else if(!j.enabled)status.textContent='자동 전송이 꺼져 있습니다. 기존 일정은 유지됩니다.';
    else if(j.lastError==='naver_reconnect_required')status.textContent='네이버 인증 갱신이 필요합니다. 계정을 다시 연결해 주세요. 기존 캘린더 설정은 유지됩니다.';
    else if(j.lastError)status.textContent='자동 전송이 켜져 있으나 최근 전송 오류가 있습니다.'+recent;
    else status.textContent='자동 전송 켜짐 · 약 1분마다 새 일정과 변경 내용을 확인합니다.'+recent;
   }catch(e){if(box.isConnected)status.textContent='연결 상태 확인 실패 · '+e.message;}
   finally{checking=false;check.disabled=false;}
  }
  check.onclick=refreshStatus;
  button.onclick=async()=>{button.disabled=true;try{status.textContent='네이버 연결 준비 중…';const j=await call('start');const dest=new URL(j.launchUrl);if(dest.origin!=='https://borshzgpwtuukryiotia.supabase.co'||dest.pathname!=='/functions/v1/landmaker-naver-auth')throw Error('연결 주소 오류');window.location.assign(dest.href);}catch(e){status.textContent=e.message;button.disabled=false;}};
  box.append(button,check,status);agenda.parentElement.append(box);
  void refreshStatus();
  const timer=setInterval(()=>{if(!box.isConnected){clearInterval(timer);return;}if(!document.hidden)void refreshStatus();},60000);
 }
 new MutationObserver(mount).observe(document.body,{childList:true,subtree:true});mount();
})();
