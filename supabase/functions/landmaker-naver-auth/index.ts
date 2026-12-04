import { createClient } from 'jsr:@supabase/supabase-js@2.49.1';
const APP = 'https://bbylbb-svg.github.io';
const BASE = 'https://borshzgpwtuukryiotia.supabase.co/functions/v1/landmaker-naver-auth';
const COOKIE = '__Host-lm-naver-state';
const encoder = new TextEncoder();
const cors = {'Access-Control-Allow-Origin':APP,'Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Vary':'Origin','Cache-Control':'no-store','Referrer-Policy':'no-referrer'};
const digest = async (value:string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value)))).map(x=>x.toString(16).padStart(2,'0')).join('');
const random = () => crypto.randomUUID()+crypto.randomUUID();
const json = (data:unknown,status=200) => Response.json(data,{status,headers:cors});
const message = (text:string,status=200) => new Response(text,{status,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Set-Cookie':COOKIE+'=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0'}});
async function encrypt(value:unknown,secret:string){
 const material=await crypto.subtle.digest('SHA-256',encoder.encode('landmaker-naver-tokens-v1:'+secret));
 const key=await crypto.subtle.importKey('raw',material,'AES-GCM',false,['encrypt']);
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,encoder.encode(JSON.stringify(value))));
 return btoa(String.fromCharCode(...iv))+'.'+btoa(String.fromCharCode(...encrypted));
}
Deno.serve(async(req:Request)=>{
 if(req.method==='OPTIONS') return new Response(null,{headers:cors});
 try{
  const clientId=Deno.env.get('NAVER_CLIENT_ID')?.trim();
  const clientSecret=Deno.env.get('NAVER_CLIENT_SECRET')?.trim();
  const serviceKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if(!clientId||!clientSecret||!serviceKey) return json({error:'네이버 서버 설정이 필요합니다.'},503);
  const db=createClient(Deno.env.get('SUPABASE_URL')!,serviceKey,{auth:{persistSession:false}});
  const url=new URL(req.url);
  if(req.method==='POST'){
   if(req.headers.get('Origin')!==APP) return json({error:'허용되지 않은 요청입니다.'},403);
   const bearer=req.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1];
   if(!bearer) return json({error:'직원 로그인이 필요합니다.'},401);
   const {data:user,error:authError}=await db.auth.getUser(bearer);
   if(authError||!user.user) return json({error:'로그인이 만료되었습니다.'},401);
   const {data:staff,error:staffError}=await db.from('lm_staff').select('auth_user_id').eq('auth_user_id',user.user.id).limit(1);
   if(staffError||!staff?.length) return json({error:'직원 권한이 필요합니다.'},403);
   const body=await req.json();
   if(body.action==='status'){
    const {data,error}=await db.from('lm_naver_connections').select('connected_at,calendar_id,enabled').eq('id',1).maybeSingle();
    if(error) throw Error('status');
    const {data:sync,error:syncError}=await db.from('lm_naver_sync_control').select('last_run_at,last_success_at,last_error,last_sent').eq('id',1).maybeSingle();
    if(syncError)throw Error('sync_status');
    return json({connected:!!data,calendarConfigured:!!data?.calendar_id,enabled:!!data?.enabled,lastRunAt:sync?.last_run_at||null,lastSuccessAt:sync?.last_success_at||null,lastError:sync?.last_error||null,lastSent:sync?.last_sent||0});
   }
   if(body.action!=='start') return json({error:'잘못된 요청입니다.'},400);
   const state=random(),launch=random();
   const {error}=await db.from('lm_naver_oauth_states').insert({state_hash:await digest(state),launch_hash:await digest(launch),staff_user_id:user.user.id,expires_at:new Date(Date.now()+600000).toISOString()});
   if(error) throw Error('state');
   // The launch ticket is short-lived and not a credential. State is sealed in HttpOnly cookie on top-level navigation.
   return json({launchUrl:BASE+'?launch='+encodeURIComponent(launch)+'&state='+encodeURIComponent(state)});
  }
  if(req.method!=='GET') return json({error:'Method not allowed'},405);
  const state=url.searchParams.get('state')||'';
  if(!/^[a-f0-9-]{72}$/.test(state)) return message('연결 요청이 만료되었거나 잘못되었습니다. 랜드메이커에서 다시 연결해 주세요.',400);
  const hash=await digest(state);
  const launch=url.searchParams.get('launch');
  if(launch){
   const {data,error}=await db.from('lm_naver_oauth_states').update({launch_hash:null}).eq('state_hash',hash).eq('launch_hash',await digest(launch)).gt('expires_at',new Date().toISOString()).select('state_hash');
   if(error||data?.length!==1) return message('연결 요청이 만료되었습니다. 다시 시작해 주세요.',400);
   const target=new URL('https://nid.naver.com/oauth2.0/authorize');
   target.search=new URLSearchParams({response_type:'code',client_id:clientId,redirect_uri:BASE,state}).toString();
   return new Response(null,{status:302,headers:{Location:target.toString(),'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Set-Cookie':COOKIE+'='+state+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600'}});
  }
  const cookie=req.headers.get('Cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
  if(cookie!==state) return message('연결을 시작한 브라우저와 다릅니다. 랜드메이커에서 다시 연결해 주세요.',400);
  const {data:claimed,error:claimError}=await db.from('lm_naver_oauth_states').delete().eq('state_hash',hash).is('launch_hash',null).gt('expires_at',new Date().toISOString()).select('staff_user_id');
  if(claimError||claimed?.length!==1) return message('이미 처리했거나 만료된 연결 요청입니다.',400);
  if(url.searchParams.has('error')) return message('네이버 연결이 취소되었습니다. 랜드메이커로 돌아가 다시 연결할 수 있습니다.',400);
  const code=url.searchParams.get('code');
  if(!code) return message('네이버 인증 코드가 없습니다.',400);
  const response=await fetch('https://nid.naver.com/oauth2.0/token',{method:'POST',body:new URLSearchParams({grant_type:'authorization_code',client_id:clientId,client_secret:clientSecret,code,state,redirect_uri:BASE}),signal:AbortSignal.timeout(15000)});
  const token=await response.json();
  if(!response.ok||!token.access_token||!token.refresh_token) return message('네이버 연결에 실패했습니다. 앱 설정과 캘린더 권한을 확인한 뒤 다시 연결해 주세요.',502);
  const {data:existing,error:readError}=await db.from('lm_naver_connections').select('id,calendar_id,enabled').eq('id',1).maybeSingle();
  if(readError) throw Error('connection_read');
  const credentials={staff_user_id:claimed[0].staff_user_id,token_ciphertext:await encrypt({access_token:token.access_token,refresh_token:token.refresh_token},serviceKey),expires_at:new Date(Date.now()+Math.max(60,Number(token.expires_in)||3600)*1000).toISOString(),connected_at:new Date().toISOString()};
  // Reauthorization updates credentials only. Never reset the chosen target or an explicit pause.
  const write=existing
   ?db.from('lm_naver_connections').update(credentials).eq('id',1)
   :db.from('lm_naver_connections').insert({id:1,...credentials,calendar_id:null,enabled:false});
  const {data:saved,error:saveError}=await write.select('id');
  if(saveError||saved?.length!==1) throw Error('save');
  return message(existing?.calendar_id&&existing.enabled
   ?'네이버 계정 연결이 완료됐습니다. 기존 대상 캘린더와 자동 전송 설정을 유지했습니다. 랜드메이커로 돌아가 주세요.'
   :'네이버 계정 연결이 완료됐습니다. 기존 설정은 유지되며 자동 전송은 꺼져 있습니다. 랜드메이커에서 연결 상태를 확인해 주세요.');
 }catch{
  return json({error:'네이버 연결 처리에 실패했습니다. 잠시 후 다시 시도해 주세요.'},500);
 }
});
