'use strict';
const SB_URL='https://borshzgpwtuukryiotia.supabase.co',SB_KEY='sb_publishable_3MP5FwBAToparHulOkdPig_XMCwNtF6';
const $=id=>document.getElementById(id),names=['★매매물건','임대물건','물건사진'];
$('login').onsubmit=async event=>{
 event.preventDefault();$('submit').disabled=true;$('status').className='';$('status').textContent='직원 로그인 확인 중…';$('results').replaceChildren();$('sample').textContent='';
 let token=null;
 try{
  const password=$('password').value;$('password').value='';
  const r=await fetch(SB_URL+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:SB_KEY,'Content-Type':'application/json'},body:JSON.stringify({email:$('email').value.trim(),password}),signal:AbortSignal.timeout(20000)});
  const session=await r.json();if(!r.ok||!session.access_token)throw Error('직원 로그인에 실패했습니다. 이메일과 비밀번호를 확인하세요.');token=session.access_token;
  for(let root=0;root<names.length;root++){
   const tr=document.createElement('tr');for(const value of [names[root],'0','조회 중…']){const td=document.createElement('td');td.textContent=value;tr.append(td)}$('results').append(tr);
   const files=new Map(),cursors=new Set();let cursor;let complete=false;
   for(let page=0;page<300;page++){
    $('status').textContent=names[root]+' · '+(page+1)+'번째 페이지 확인 중…';
    const response=await fetch(SB_URL+'/functions/v1/landmaker-mybox-probe',{method:'POST',headers:{apikey:SB_KEY,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({root,...(cursor?{cursor}:{})}),signal:AbortSignal.timeout(45000)});
    const data=await response.json();
    if(!response.ok){tr.cells[2].textContent='실패';throw Error(names[root]+' 조회 실패: '+(data.error||response.status)+(data.upstreamStatus?' (MYBOX '+data.upstreamStatus+')':''));}
    for(const file of data.resources||[])files.set(file.resourceId,file);
    tr.cells[1].textContent=String(files.size);
    if(!data.nextCursor){complete=true;break}
    if(cursors.has(data.nextCursor))throw Error('페이지가 반복되어 중단했습니다.');cursors.add(data.nextCursor);cursor=data.nextCursor;
   }
   if(!complete){tr.cells[2].textContent='미완료';throw Error('조회 한도를 초과했습니다. 현재 개수는 부분 집계입니다.');}
   tr.cells[2].textContent='전체 조회 완료';
   $('sample').textContent+=names[root]+' · 파일명 표본 (최대 20개)\n'+[...files.values()].slice(0,20).map(x=>x.name).join('\n')+'\n\n';
  }
  $('status').textContent='세 폴더 전체 조회 완료 · 원본 변경 없음';$('login').hidden=true;
 }catch(error){$('status').className='error';$('status').textContent=error.name==='TimeoutError'?'시간 초과 · 전체 조회 미완료':error.message;}
 finally{token=null;$('submit').disabled=false;}
};
