import {MyboxStorage,supabaseDirectory} from '../../../storage-service/mybox-storage.mjs';
import {NcloudStorage} from '../../../photo-service/ncloud-storage.mjs';
import {buildArchive,TABLES} from '../../../archive-transfer/export.mjs';
import {cleanLegacyObject} from '../../../storage-service/legacy-cleanup.mjs';
import {sha256} from '../../../photo-service/image.mjs';
const base=Deno.env.get('SUPABASE_URL'),service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
async function db(path,body?,method=body?'POST':'GET'){const r=await fetch(base+'/rest/v1/'+path,{method,headers:{apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json',Prefer:'return=representation'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(25000)});if(!r.ok)throw Error('db_'+r.status);return r.status===204?null:r.json();}
const origin='https://bbylbb-svg.github.io';
Deno.serve(async req=>{
 const cors={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Vary':'Origin'};
 const reply=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...cors}});
 try{
  if(req.headers.get('Origin')&&req.headers.get('Origin')!==origin)return reply({error:'origin'},403);
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
  if(req.method!=='POST')return reply({error:'method'},405);
  if(Number(req.headers.get('content-length'))>4096)return reply({error:'size'},413);
  const body=await req.json();
  const job=await db('rpc/lm_mybox_job_auth',{p_token:req.headers.get('x-job-token')});
  if(!job){
   if(!['backup','archiveTicket'].includes(body.action))return reply({error:'auth'},401);
   const auth=req.headers.get('Authorization')||'';
   const r=await fetch(base+'/auth/v1/user',{headers:{Authorization:auth,apikey:Deno.env.get('SUPABASE_ANON_KEY')||''},signal:AbortSignal.timeout(10000)});
   if(!r.ok)return reply({error:'auth'},401);const u=await r.json();
   if(!new Set(['1314d753-e564-49e2-8fcc-725e3756fe2f','720d2c80-1ef1-4d7f-a015-e8862c85ad0c','87721c1c-258a-4013-a966-73d87e679ef8','9794449c-0b4f-40ce-a698-ecbb90a8626a']).has(u.id))return reply({error:'forbidden'},403);
  }
  if(!['probe','migrate','backup','purgeLegacy','archiveBuild','archiveTicket'].includes(body.action))return reply({error:'action'},400);
  let legacy=null;try{legacy=new NcloudStorage({accessKey:Deno.env.get('NCLOUD_PHOTO_ACCESS_KEY'),secretKey:Deno.env.get('NCLOUD_PHOTO_SECRET_KEY'),bucket:Deno.env.get('NCLOUD_PHOTO_BUCKET')});}catch{}
  const storage=new MyboxStorage({token:Deno.env.get('MYBOX_ACCESS_TOKEN'),legacy,directoryStore:supabaseDirectory(Deno.env.get('SUPABASE_URL'),Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'))});
  if(body.action==='archiveBuild'){
   if(!TABLES[body.table])return reply({error:'archive_table'},400);
   return reply(await buildArchive({table:body.table,storage,
    readVersion:async table=>(await db('lm_archive_catalog?table_name=eq.'+table+'&select=version'))[0]?.version,
    readPage:async(table,key,after)=>db(table+'?'+new URLSearchParams({select:'*',order:key+'.asc',limit:'1000',...(after?{[key]:'gt.'+after}:{})})),
    publish:async(table,version,metadata)=>{const result=await db('lm_archive_catalog?table_name=eq.'+table+'&version=eq.'+version,metadata,'PATCH');return result?.length===1;}
   }));
  }
  if(body.action==='archiveTicket'){
   if(!TABLES[body.table])return reply({error:'archive_table'},400);
   const meta=(await db('lm_archive_catalog?table_name=eq.'+body.table))[0];
   if(!meta?.blob_key||meta.blob_version!==body.version||(body.table!=='lm_kakao_shared_messages'&&meta.version!==meta.blob_version))return reply({error:'archive_not_ready'},409);
   if(!meta.blob_key.startsWith('backups/archive-'+body.table+'-v'+meta.blob_version+'-'))throw Error('managed_scope');
   return reply({...await storage.downloadTicket(meta.blob_key),table:body.table,version:meta.blob_version,sha256:meta.sha256,bytes:meta.bytes,rows:meta.row_count,cursor:meta.cursor});
  }
  if(body.action==='probe'&&body.checkDirectDownload===true){
   const state=(await db('lm_storage_control?id=eq.1'))[0]?.state||{};if(!state.backup?.verified)throw Error('source_missing');
   let key=state.backup.key;
   if(body.archive&&TABLES[body.archive]){const meta=(await db('lm_archive_catalog?table_name=eq.'+body.archive))[0];if(!meta?.blob_key)throw Error('source_missing');key=meta.blob_key;}
   if(body.photo===true){const photo=(await db('lm_photo_assets?select=object_key&state=eq.ready&order=id&limit=1'))[0];if(!photo)throw Error('source_missing');key=photo.object_key;}
   const ticket=await storage.downloadTicket(key);
   const r=await fetch(ticket.url,{headers:{Origin:origin,Range:'bytes=0-63'},redirect:'error',signal:AbortSignal.timeout(20000)});
   const allowOrigin=r.headers.get('access-control-allow-origin');await r.body?.cancel();
   return reply({ok:r.ok,status:r.status,corsAllowed:allowOrigin==='*'||allowOrigin===origin,allowOrigin,expiresIn:ticket.expiresIn});
  }
  if(body.action==='probe'&&body.checkViewer===true){
   const file=(await db('lm_document_files?select=id,property_id,object_key&state=eq.ready&deleted_at=is.null&order=id&limit=1'))[0];if(!file)throw Error('source_missing');
   const allowed=await db('rpc/lm_document_dispatch',{p_user:'720d2c80-1ef1-4d7f-a015-e8862c85ad0c',p_action:'checkDownload',p_args:{propertyId:file.property_id,fileId:file.id}});
   if(allowed.object_key!==file.object_key)throw Error('managed_scope');
   const result=await storage.webOpen(file.object_key),url=new URL(result.url);
   return reply({ok:true,viewerVerified:url.origin==='https://mybox.naver.com'&&url.searchParams.get('fileResourceKey')===result.resourceId,webEditable:result.webEditable});
  }
  if(body.action==='probe'){
   const text=JSON.stringify({format:'landmaker-storage-check',createdAt:new Date().toISOString()}),bytes=new TextEncoder().encode(text),key='backups/check-'+crypto.randomUUID()+'.json';
   await storage.put(key,bytes);return reply({ok:true,verified:true,bytes:bytes.length});
  }
  if(body.action==='purgeLegacy'){
   const state=(await db('lm_storage_control?id=eq.1'))[0]?.state||{};
   if(!state.complete||!legacy)throw Error('cleanup_not_ready');
   const approved=new Set(state.migrated||[]),done=new Set(state.cleanup?.keys||[]);
   const photos=await db('lm_photo_assets?select=object_key,thumb_key,hash,thumb_hash,bytes,thumb_bytes&order=id'),docs=await db('lm_document_files?select=object_key,hash,bytes&order=id');
   const objects=[...photos.flatMap(p=>[{key:p.object_key,hash:p.hash,bytes:p.bytes},{key:p.thumb_key,hash:p.thumb_hash,bytes:p.thumb_bytes}]),...docs.map(d=>({key:d.object_key,hash:d.hash,bytes:d.bytes}))].filter(o=>approved.has(o.key));
   const started=Date.now();let count=0;
   for(const object of objects){if(done.has(object.key))continue;if(count>=6||Date.now()-started>35000)break;
    await cleanLegacyObject({object,approvedKeys:approved,mybox:storage,legacy});done.add(object.key);count++;
    const current=(await db('lm_storage_control?id=eq.1'))[0]?.state||{};
    await db('lm_storage_control?id=eq.1',{state:{...current,cleanup:{keys:[...done],total:objects.length,complete:done.size===objects.length,updatedAt:new Date().toISOString()}}},'PATCH');
   }
   return reply({ok:true,removed:done.size,total:objects.length,complete:done.size===objects.length});
  }
  if(body.action==='migrate'){
   const photos=await db('lm_photo_assets?select=object_key,thumb_key,hash,thumb_hash,bytes,thumb_bytes&order=id'),docs=await db('lm_document_files?select=object_key,hash,bytes&order=id');
   const objects=[...photos.flatMap(p=>[{key:p.object_key,hash:p.hash,bytes:p.bytes},{key:p.thumb_key,hash:p.thumb_hash,bytes:p.thumb_bytes}]),...docs.map(d=>({key:d.object_key,hash:d.hash,bytes:d.bytes}))];
   const saved=(await db('lm_storage_control?id=eq.1'))[0]?.state||{},done=new Set(saved.migrated||[]);let count=0;const started=Date.now();
   for(const o of objects){if(done.has(o.key))continue;if(count>=6||Date.now()-started>35000)break;
    const existing=await storage.get(o.key,{managedOnly:true});const source=existing||await legacy?.get(o.key);if(!source)throw Error('source_missing');
    const bytes=new Uint8Array(await new Response(source.body).arrayBuffer());if(bytes.length!==Number(o.bytes)||await sha256(bytes)!==o.hash)throw Error('source_integrity');
    await storage.put(o.key,bytes);done.add(o.key);count++;
    const current=(await db('lm_storage_control?id=eq.1'))[0]?.state||{};
    await db('lm_storage_control?id=eq.1',{state:{...current,migrated:[...done],total:objects.length,updatedAt:new Date().toISOString(),complete:done.size>=objects.length}},'PATCH');
   }
   return reply({ok:true,verified:done.size,total:objects.length,complete:done.size>=objects.length});
  }
  const latest=(await db('lm_cloud_workspace?select=version,data,updated_at&limit=1'))[0];if(!latest?.data)throw Error('source_missing');
  const day=new Date().toISOString().slice(0,10),state=(await db('lm_storage_control?id=eq.1'))[0]?.state||{};
  const retained=await db('rpc/lm_storage_business_backup',{});
  const payload={format:'landmaker-cloud-backup',backupFormatVersion:2,serverVersion:latest.version,snapshotUpdatedAt:latest.updated_at,data:latest.data,retainedBusinessBackup:retained,files:{photos:await db('lm_photo_assets?select=*&order=id'),photoLinks:await db('lm_photo_links?select=*'),documents:await db('lm_document_files?select=*&order=id')}};
  const bytes=new TextEncoder().encode(JSON.stringify(payload)),digest=await sha256(bytes);
  const key='backups/workspace-'+day+'-v'+latest.version+'-'+digest+'.json';
  await storage.put(key,bytes);
  const backup={day,version:latest.version,bytes:bytes.length,verified:true,key};
  const current=(await db('lm_storage_control?id=eq.1'))[0]?.state||{};
  await db('lm_storage_control?id=eq.1',{state:{...current,backup}},'PATCH');
  return reply({ok:true,...backup});
 }catch(e){const code=/^(archive_[a-z_]+|cleanup_[a-z_0-9]+|db_\d+|mybox_\d+_[a-z_]+|mybox_upload_\d+|mybox_read_\d+|managed_[a-z_]+|source_[a-z_]+|mybox_verify_[a-z_]+|missing_mybox_token|storage_host)$/.test(e.message)?e.message:'storage_failed';return reply({error:code},502);}
});
