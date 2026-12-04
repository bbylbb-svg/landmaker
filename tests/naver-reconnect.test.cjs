const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {webcrypto}=require('node:crypto');
const {stripTypeScriptTypes}=require('node:module');
const source=fs.readFileSync('supabase/functions/landmaker-naver-auth/index.ts','utf8');
function fixture(existing,{readError=false,staff=true}={}){
 const writes=[];let handler;
 const connection=existing?{...existing}:null;
 function query(table){
  let op='select',payload;
  const q={
   select(){return q},eq(){return q},is(){return q},gt(){return q},limit(){return q},
   update(v){op='update';payload=v;return q},
   insert(v){op='insert';payload=v;return q},
   delete(){op='delete';return q},
   maybeSingle:async()=>{
    if(table==='lm_naver_connections')return {data:connection,error:readError?{message:'read failed'}:null};
    if(table==='lm_naver_sync_control')return {data:{last_success_at:'2026-12-04T01:00:00Z',last_error:null,last_sent:2},error:null};
    return {data:null,error:null};
   },
   then(resolve,reject){
    let result;
    if(table==='lm_staff')result={data:staff?[{auth_user_id:'staff-user'}]:[],error:null};
    else if(table==='lm_naver_oauth_states')result={data:[{staff_user_id:'staff-user'}],error:null};
    else if(table==='lm_naver_connections'&&op!=='select'){
     writes.push({op,payload});result={data:[{id:1}],error:null};
    }else result={data:[],error:null};
    return Promise.resolve(result).then(resolve,reject);
   }
  };return q;
 }
 const db={from:query,auth:{getUser:async()=>({data:{user:{id:'staff-user'}},error:null})}};
 const js=stripTypeScriptTypes(source.replace(/^import .*from .*;\n/m,''),{mode:'strip'});
 const env={NAVER_CLIENT_ID:'test-id',NAVER_CLIENT_SECRET:'test-secret',SUPABASE_SERVICE_ROLE_KEY:'test-service-key',SUPABASE_URL:'https://example.test'};
 vm.runInNewContext(js,{createClient:()=>db,Deno:{env:{get:k=>env[k]},serve:f=>handler=f},TextEncoder,TextDecoder,crypto:webcrypto,URL,URLSearchParams,Response,Request,AbortSignal,atob,btoa,fetch:async()=>Response.json({access_token:'fake-access',refresh_token:'fake-refresh',expires_in:3600})});
 return {writes,handler,connection};
}
function callback(){const state='a'.repeat(72);return new Request('https://example.test/?state='+state+'&code=example',{headers:{Cookie:'__Host-lm-naver-state='+state}})}
test('reauthorization replaces only tokens and preserves chosen calendar and enabled state',async()=>{
 for(const enabled of [true,false]){
  const f=fixture({id:1,calendar_id:'75116390',enabled});
  const response=await f.handler(callback());
  assert.equal(response.status,200);
  assert.equal(f.writes.length,1);assert.equal(f.writes[0].op,'update');
  const fields=f.writes[0].payload;
  assert.equal(Object.hasOwn(fields,'calendar_id'),false);
  assert.equal(Object.hasOwn(fields,'enabled'),false);
  assert.ok(fields.token_ciphertext);assert.equal(fields.staff_user_id,'staff-user');
  assert.equal(f.connection.calendar_id,'75116390');assert.equal(f.connection.enabled,enabled);
 }
});
test('first connection stays disabled and database read failures never overwrite config',async()=>{
 const fresh=fixture(null);
 assert.equal((await fresh.handler(callback())).status,200);
 assert.equal(fresh.writes[0].op,'insert');
 assert.equal(fresh.writes[0].payload.calendar_id,null);
 assert.equal(fresh.writes[0].payload.enabled,false);
 const failed=fixture({id:1,calendar_id:'75116390',enabled:true},{readError:true});
 assert.equal((await failed.handler(callback())).status,500);assert.equal(failed.writes.length,0);
});
test('staff status exposes health, not credentials, and rejects outsiders',async()=>{
 const f=fixture({id:1,calendar_id:'75116390',enabled:true,token_ciphertext:'do-not-expose'});
 const request=()=>new Request('https://example.test/',{method:'POST',headers:{Origin:'https://bbylbb-svg.github.io',Authorization:'Bearer fake','Content-Type':'application/json'},body:JSON.stringify({action:'status'})});
 const result=await (await f.handler(request())).json();
 assert.equal(result.enabled,true);assert.equal(result.calendarConfigured,true);assert.equal(result.lastSent,2);
 assert.equal(JSON.stringify(result).includes('do-not-expose'),false);
 const outsider=fixture(null,{staff:false});
 assert.equal((await outsider.handler(request())).status,403);
});
