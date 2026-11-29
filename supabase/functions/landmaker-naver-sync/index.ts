import {createClient} from 'jsr:@supabase/supabase-js@2.49.1';
type Schedule=Record<string,unknown>;
const enc=new TextEncoder();
const str=(v:unknown)=>v==null?'':String(v);
const esc=(v:unknown)=>str(v).replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,');
const hash=async(v:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(v)))).map(x=>x.toString(16).padStart(2,'0')).join('');
const dateOk=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const timeOk=(v:string)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const addDay=(v:string)=>new Date(Date.parse(v+'T00:00:00Z')+86400000).toISOString().slice(0,10);
const stamp=(d:Date)=>d.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
function fold(s:string){let out='',bytes=0;for(const c of s){const n=enc.encode(c).length;if(bytes+n>75){out+='\r\n ';bytes=1;}out+=c;bytes+=n;}return out;}
function eventData(s:Schedule){
 const date=str(s.date),time=str(s.time).trim()||'09:00',title=str(s.content).trim();
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 if(!s.id||!dateOk(date)||date<today||s.kind==='todo'||s.source==='naver-ics'||!title||title==='업무 일정')return null;
 const allDay=false;if(!timeOk(time))return null;
 const endDate=dateOk(str(s.endDate))&&str(s.endDate)>=date?str(s.endDate):date;
 const details=[str(s.description),s.staff?'담당: '+str(s.staff):'',s.done===true?'랜드메이커 완료':''].filter(Boolean).join('\n');
 return {id:str(s.id),date,time,allDay,endDate,endTime:timeOk(str(s.endTime))?str(s.endTime):'',title,description:details,place:str(s.place)};
}
function calendar(event:NonNullable<ReturnType<typeof eventData>>){
 const uid=event.id+'@landmaker',now=stamp(new Date());
 const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Landmaker//Naver Sync//KO','CALSCALE:GREGORIAN','BEGIN:VTIMEZONE','TZID:Asia/Seoul','BEGIN:STANDARD','DTSTART:19700101T000000','TZOFFSETFROM:+0900','TZOFFSETTO:+0900','TZNAME:KST','END:STANDARD','END:VTIMEZONE','BEGIN:VEVENT','UID:'+esc(uid),'DTSTAMP:'+now,'LAST-MODIFIED:'+now,'SUMMARY:'+esc(event.title),'DESCRIPTION:'+esc(event.description),'LOCATION:'+esc(event.place)];
 if(event.allDay)lines.push('DTSTART;VALUE=DATE:'+event.date.replace(/-/g,''),'DTEND;VALUE=DATE:'+addDay(event.endDate).replace(/-/g,''));
 else{
  const start=new Date(event.date+'T'+event.time+':00+09:00');
  let end=event.endTime?new Date(event.endDate+'T'+event.endTime+':00+09:00'):event.endDate>event.date?new Date(event.endDate+'T'+event.time+':00+09:00'):new Date(start.getTime()+3600000);
  if(end<=start)end=event.endTime?new Date(end.getTime()+86400000):new Date(start.getTime()+3600000);
  lines.push('DTSTART:'+stamp(start),'DTEND:'+stamp(end));
 }
 lines.push('SEQUENCE:'+Math.floor(Date.now()/1000),'STATUS:CONFIRMED','END:VEVENT','END:VCALENDAR');return {uid,ics:lines.map(fold).join('\r\n')+'\r\n'};
}
async function crypt(value:string,secret:string,decrypt:boolean){
 const material=await crypto.subtle.digest('SHA-256',enc.encode('landmaker-naver-tokens-v1:'+secret));
 const key=await crypto.subtle.importKey('raw',material,'AES-GCM',false,decrypt?['decrypt']:['encrypt']);
 if(decrypt){const [i,c]=value.split('.');return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:Uint8Array.from(atob(i),c=>c.charCodeAt(0))},key,Uint8Array.from(atob(c),c=>c.charCodeAt(0))));}
 const iv=crypto.getRandomValues(new Uint8Array(12));const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,enc.encode(value)));return btoa(String.fromCharCode(...iv))+'.'+btoa(String.fromCharCode(...ciphertext));
}
Deno.serve(async(req:Request)=>{
 const json=(v:unknown,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store'}});
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 const secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
 const db=createClient(Deno.env.get('SUPABASE_URL')!,secret,{auth:{persistSession:false}});
 let locked=false;
 try{
  // This worker uses a restricted random key, never the project's admin key, in the cron request.
  const {data:control,error:controlError}=await db.from('lm_naver_sync_control').select('worker_secret').eq('id',1).single();
  if(controlError)throw Error('worker_configuration');
  const supplied=req.headers.get('X-Landmaker-Worker')||'';
  if(!supplied||await hash(supplied)!==await hash(control.worker_secret))return json({error:'Unauthorized'},401);
  const {data:connection,error:connectionError}=await db.from('lm_naver_connections').select('*').eq('id',1).single();
  if(connectionError||!connection)return json({error:'not_connected'},409);
  if(!connection.enabled||!connection.calendar_id)return json({skipped:'disabled'});
  const {data:claimed,error:claimError}=await db.rpc('lm_naver_sync_claim');
  if(claimError)throw Error('lease');if(!claimed)return json({skipped:'busy'});locked=true;
  let tokens=JSON.parse(await crypt(connection.token_ciphertext,secret,true));
  if(Date.parse(connection.expires_at)<Date.now()+120000){
   const refresh=await fetch('https://nid.naver.com/oauth2.0/token',{method:'POST',body:new URLSearchParams({grant_type:'refresh_token',client_id:Deno.env.get('NAVER_CLIENT_ID')!,client_secret:Deno.env.get('NAVER_CLIENT_SECRET')!,refresh_token:tokens.refresh_token}),signal:AbortSignal.timeout(10000)});
   const t=await refresh.json();if(!refresh.ok||!t.access_token)throw Error('naver_reconnect_required');
   tokens={access_token:t.access_token,refresh_token:t.refresh_token||tokens.refresh_token};
   const {error}=await db.from('lm_naver_connections').update({token_ciphertext:await crypt(JSON.stringify(tokens),secret,false),expires_at:new Date(Date.now()+(Number(t.expires_in)||3600)*1000).toISOString()}).eq('id',1).eq('connected_at',connection.connected_at);if(error)throw Error('refresh_save');
  }
  const {data:schedules,error:snapshotError}=await db.rpc('lm_naver_sync_snapshot');if(snapshotError)throw Error('snapshot');
  const {data:sent,error:sentError}=await db.from('lm_naver_synced').select('schedule_id,fingerprint').eq('calendar_id',connection.calendar_id);if(sentError)throw Error('synced_read');
  const known=new Map((sent||[]).map((s:{schedule_id:string,fingerprint:string})=>[s.schedule_id,s.fingerprint]));
  let count=0,unchanged=0;const processes=[];const started=Date.now();const seen=new Set<string>();
  const body=await req.json().catch(()=>({}));
  for(const schedule of schedules||[]){
   if(body.scheduleId && str(schedule.id)!==str(body.scheduleId))continue;
   const event=eventData(schedule);if(!event||seen.has(event.id))continue;seen.add(event.id);
   const fingerprint=await hash(JSON.stringify(event));
   if(known.get(event.id)===fingerprint&&!body.verify){unchanged++;continue;}
   if(count>=10||Date.now()-started>40000)break;
   const {uid,ics}=calendar(event);
   const response=await fetch('https://openapi.naver.com/calendar/createSchedule.json',{method:'POST',headers:{Authorization:'Bearer '+tokens.access_token},body:new URLSearchParams({calendarId:connection.calendar_id,scheduleIcalString:ics}),signal:AbortSignal.timeout(8000)});
   const result=await response.json();if(!response.ok||result.result!=='success'){
    const diagnostic={status:response.status,keys:Object.keys(result),result:result.result,errorCode:result.errorCode||result.error_code,errorMessage:result.errorMessage||result.error_description,returnValue:result.returnValue};
    await db.from('lm_naver_sync_control').update({last_error:JSON.stringify(diagnostic).slice(0,1500)}).eq('id',1);
    return json({error:'naver_rejected',diagnostic},502);
   }
   if(str(result.returnValue?.calendarId)!==connection.calendar_id)throw Error('target_mismatch');
   const {error}=await db.from('lm_naver_synced').upsert({calendar_id:connection.calendar_id,schedule_id:event.id,fingerprint,uid,synced_at:new Date().toISOString()});if(error)throw Error('synced_save');
   processes.push(str(result.returnValue?.processType));count++;
  }
  await db.from('lm_naver_sync_control').update({last_success_at:new Date().toISOString(),last_error:null,last_sent:count}).eq('id',1);
  return json({sent:count,unchanged,processes});
 }catch(e){
  const allowed=['worker_configuration','lease','naver_reconnect_required','refresh_save','snapshot','synced_read','target_mismatch','synced_save'];const raw=e instanceof Error?e.message:'';const code=allowed.includes(raw)||/^naver_http_\d{3}_[a-zA-Z0-9_-]+$/.test(raw)?raw:'sync_failed';
  if(locked)await db.from('lm_naver_sync_control').update({last_error:code}).eq('id',1);
  return json({error:code},502);
 }finally{if(locked)await db.from('lm_naver_sync_control').update({lease_until:new Date(0).toISOString()}).eq('id',1);}
});
