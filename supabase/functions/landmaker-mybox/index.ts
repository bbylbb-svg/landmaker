import './model.js';
const M=globalThis.LMMyboxModel;
const staff=new Set(['1314d753-e564-49e2-8fcc-725e3756fe2f','720d2c80-1ef1-4d7f-a015-e8862c85ad0c','87721c1c-258a-4013-a966-73d87e679ef8','9794449c-0b4f-40ce-a698-ecbb90a8626a']);
const roots=['★매매물건','임대물건','물건사진'].map(x=>'/광장지인 공동물건장/'+x+'/');
const base=Deno.env.get('SUPABASE_URL'),service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const cors={'Access-Control-Allow-Origin':'https://bbylbb-svg.github.io','Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info','Access-Control-Allow-Methods':'POST,OPTIONS','Cache-Control':'no-store','Vary':'Origin'};
async function db(path,body,method='POST',prefer='return=representation'){
 const r=await fetch(base+'/rest/v1/'+path,{method,headers:{apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json',Prefer:prefer},...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000)});
 if(!r.ok)throw Error('database_'+r.status);if(r.status===204)return null;const text=await r.text();return text?JSON.parse(text):null;
}
async function mybox(endpoint){const token=Deno.env.get('MYBOX_ACCESS_TOKEN');if(!token)throw Error('missing_token');const r=await fetch('https://open-api.mybox.naver.com/v1/'+endpoint,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('mybox_'+r.status);return r.json();}
function pathSafe(p){return roots.some(r=>p.startsWith(r))&&!/[\\\u0000-\u001f]/.test(p)&&!p.split('/').some(x=>x==='..'||x==='.');}
async function runJob(){
 const claim=await db('rpc/lm_mybox_claim',{});if(!claim)return {status:'busy_or_not_due'};
 let state=claim.state,done=false;
 try{
  if(!state.run){state={run:crypto.randomUUID(),queue:[],visited:[],counts:{0:0,1:0,2:0},folders:{0:0,1:0,2:0}};for(let root=0;root<3;root++){
   const d=await mybox('search/resources/folders?'+new URLSearchParams({path:roots[root],count:'20'}));const f=d.resources?.find(x=>x.path===roots[root]||x.path===roots[root].slice(0,-1));if(!f?.resourceId)throw Error('root_not_found_'+root);state.queue.push({root,id:f.resourceId,path:roots[root],cursor:null});state.visited.push(f.resourceId);
  }}
  const started=Date.now();let pages=0;
  while(state.queue.length&&pages<60&&Date.now()-started<40000){
   const task=state.queue[0];if(!pathSafe(task.path))throw Error('unsafe_path');
   const params=new URLSearchParams({count:'1000',sort:'name,asc'});if(task.cursor)params.set('cursor',task.cursor);
   const data=await mybox('drive/folders/'+encodeURIComponent(task.id)+'/resources?'+params);if(!Array.isArray(data.resources))throw Error('invalid_resources');
   const files=[],folders=[];for(const item of data.resources){if(typeof item.name!=='string'||/[\/\\\u0000-\u001f]/.test(item.name)||item.name==='.'||item.name==='..'||typeof item.resourceId!=='string'||item.parentId!==task.id)throw Error('invalid_resource');const path=task.path+item.name;if(!pathSafe(path))throw Error('unsafe_resource');if(item.type==='folder'){if(task.root===2&&item.name==='_랜드메이커')continue;if(!state.visited.includes(item.resourceId)){folders.push({root:task.root,id:item.resourceId,path:path+'/',cursor:null});state.visited.push(item.resourceId);state.folders[task.root]++;}}else if(item.type==='file'){const row={resource_id:item.resourceId,root:task.root,name:item.name,path,parent_id:item.parentId,category:item.category||null,size:item.size??null,modified_at:item.modifiedAt||null,seen_run:state.run,missing:false,updated_at:new Date().toISOString()};row.parsed=M.parse(row);files.push(row);}else throw Error('unknown_resource_type');}
   if(files.length)await db('lm_mybox_files?on_conflict=resource_id',files,'POST','resolution=merge-duplicates,return=minimal');
   state.counts[task.root]+=files.length;const next=data.responseMetaData?.nextCursor;
   if(next&&next===task.cursor)throw Error('repeated_cursor');
   if(next){task.cursor=next;}else state.queue.shift();state.queue.push(...folders);pages++;
  }
  if(!state.queue.length){
   await db('lm_mybox_files?seen_run=neq.'+state.run,{missing:true},'PATCH','return=minimal');
   state.finalize=true;
   await db('lm_mybox_status?id=eq.1',{status:'matching',error:null,counts:{files:state.counts,folders:state.folders},updated_at:new Date().toISOString()},'PATCH','return=minimal');
  }else await db('lm_mybox_status?id=eq.1',{status:'syncing',error:null,counts:{files:state.counts,folders:state.folders},updated_at:new Date().toISOString()},'PATCH','return=minimal');
  const saved=await db('rpc/lm_mybox_checkpoint',{p_lease:claim.lease,p_state:state,p_done:done,p_failed:false});if(!saved)throw Error('lease_expired');
  return {status:state.finalize?'queued_matching':'checkpoint',pages};
 }catch(e){const safe=/^(mybox_\d+|database_\d+|root_not_found_\d|invalid_resources|invalid_resource|unsafe_path|unsafe_resource|unknown_resource_type|repeated_cursor|missing_token|lease_expired)$/.test(e.message)?e.message:'sync_failed';await db('lm_mybox_status?id=eq.1',{status:'error',error:safe,updated_at:new Date().toISOString()},'PATCH','return=minimal');await db('rpc/lm_mybox_checkpoint',{p_lease:claim.lease,p_state:state,p_done:false,p_failed:true});return {status:'error',error:safe};}
}
Deno.serve(async req=>{
 const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,'Content-Type':'application/json'}});
 if(req.headers.get('Origin')&&req.headers.get('Origin')!=='https://bbylbb-svg.github.io')return reply({error:'origin'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});if(req.method!=='POST')return reply({error:'method'},405);
 try{
  const body=await req.json();
  if(body.action==='job'){
   if(!await db('rpc/lm_mybox_job_auth',{p_token:req.headers.get('x-job-token')}))return reply({error:'auth'},401);
   return reply(await runJob());
  }
  const auth=req.headers.get('Authorization')||'';if(!auth.startsWith('Bearer '))return reply({error:'auth'},401);
  const r=await fetch(base+'/auth/v1/user',{headers:{Authorization:auth,apikey:Deno.env.get('SUPABASE_ANON_KEY')||''},signal:AbortSignal.timeout(10000)});if(!r.ok)return reply({error:'auth'},401);const user=await r.json();if(!staff.has(user.id))return reply({error:'forbidden'},403);
  if(body.action==='tokenDate'){
   if(user.id!=='720d2c80-1ef1-4d7f-a015-e8862c85ad0c')return reply({error:'forbidden'},403);
   if(typeof body.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(body.date)||!Number.isFinite(Date.parse(body.date)))return reply({error:'invalid_date'},400);
   await db('lm_mybox_status?id=eq.1',{token_expires_at:body.date},'PATCH','return=minimal');return reply({ok:true});
  }
  if(body.action==='link'){
   if(typeof body.resourceId!=='string'||typeof body.propertyKey!=='string'||!['manual','rejected'].includes(body.decision)||!Number.isInteger(body.version))return reply({error:'invalid_link'},400);
   const result=await db('rpc/lm_mybox_set_link',{p_resource:body.resourceId,p_property:body.propertyKey,p_decision:body.decision,p_version:body.version,p_user:user.id});return reply(result,result.ok?200:409);
  }
  if(!['download','webOpen','photoTicket'].includes(body.action)||typeof body.resourceId!=='string')return reply({error:'action'},400);
  const rows=await db('lm_mybox_files?resource_id=eq.'+encodeURIComponent(body.resourceId)+'&missing=eq.false&limit=1',undefined,'GET');const f=rows[0];if(!f)return reply({error:'file_not_found'},404);
  // Revalidate current metadata and ancestry before retrieving any file bytes.
  let item=await mybox('drive/resources/'+encodeURIComponent(f.resource_id));if(item.type!=='file'||item.name!==f.name||item.parentId!==f.parent_id)return reply({error:'file_changed_wait_for_sync'},409);
  const rootData=await mybox('search/resources/folders?'+new URLSearchParams({path:roots[f.root],count:'20'}));const target=rootData.resources?.find(x=>x.path===roots[f.root]||x.path===roots[f.root].slice(0,-1))?.resourceId;
  let parent=item.parentId,valid=false;for(let depth=0;depth<40&&parent;depth++){if(target&&target===parent){valid=true;break}const folder=await mybox('drive/resources/'+encodeURIComponent(parent));if(folder.type!=='folder')break;parent=folder.parentId;}
  if(!valid)return reply({error:'outside_scope'},403);
  if(body.action==='webOpen'){
   if(f.root===2||!(/\.(xlsx?|csv|cell)$/i.test(f.name)))return reply({error:'web_edit_unsupported'},400);
   const url=new URL('https://mybox.naver.com/main/web/my/doc-viewer');url.search=new URLSearchParams({resourceKey:item.parentId,fileResourceKey:f.resource_id,downloadable:'true',editable:'true'}).toString();
   return reply({url:url.href,name:item.name,size:item.size??f.size,webEditable:Number(item.size??f.size)>0&&Number(item.size??f.size)<60*1024*1024});
  }
  const d=await mybox('drive/files/'+encodeURIComponent(f.resource_id)+'/download');const url=new URL(d.downloadUrl);if(url.protocol!=='https:'||!/(^|\.)(naver\.com|naver\.net|navercorp\.com|ncloud\.com|pstatic\.net)$/.test(url.hostname))return reply({error:'unsupported_download_host'},502);
  if(body.action==='photoTicket'){
   if(f.root!==2||!(/\.(jpe?g|png|webp|gif)$/i.test(f.name))||!Number.isFinite(Number(d.expiresIn))||Number(d.expiresIn)<=0||Number(d.expiresIn)>600)return reply({error:'photo_ticket'},400);
   return reply({url:url.href,expiresIn:Number(d.expiresIn),direct:true});
  }
  const bytes=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(30000)});if(!bytes.ok)return reply({error:'download_failed'},502);
  const image=/\.(jpe?g|png|webp|gif)$/i.test(f.name);return new Response(bytes.body,{headers:{...cors,'Content-Type':image?(bytes.headers.get('Content-Type')||'application/octet-stream'):'application/octet-stream','X-Content-Type-Options':'nosniff','Content-Disposition':(image?'inline':'attachment')+"; filename*=UTF-8''"+encodeURIComponent(f.name)}});
 }catch{return reply({error:'request_failed'},502);}
});
