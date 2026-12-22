// Managed files stay strictly below the previously authorized photo root.
import {sha256} from '../photo-service/image.mjs';
export const MANAGED_ROOT='/광장지인 공동물건장/물건사진/';
const MANAGED='_랜드메이커';
export function objectName(key){
 if(!/^(photos\/[a-f0-9-]+\/(full|thumb)\.jpg|documents\/[a-f0-9-]+\/original\.(xlsx|xls|pdf|docx|doc|pptx|ppt|hwp|hwpx)|backups\/[a-zA-Z0-9_.-]+\.json(?:\.gz)?)$/.test(key))throw Error('managed_key');
 return key.replaceAll('/','--');
}
export function storageURL(value){const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||!/(^|\.)(naver\.com|naver\.net|navercorp\.com|ncloud\.com|pstatic\.net)$/.test(u.hostname))throw Error('storage_host');return u.href;}
export class MyboxStorage{
 constructor({token,legacy=null,fetcher=fetch,directoryStore=null,spacing=500}){if(!token)throw Error('missing_mybox_token');this.token=token;this.legacy=legacy;this.fetcher=fetcher;this.parent=null;this.list=null;this.nextCall=0;this.directoryStore=directoryStore;this.spacing=spacing;}
 async api(path,body,retry=true){const wait=this.nextCall-Date.now();if(wait>0)await new Promise(r=>setTimeout(r,wait));this.nextCall=Date.now()+(path.startsWith('search/')?4*this.spacing:this.spacing);const r=await this.fetcher('https://open-api.mybox.naver.com/v1/'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+this.token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(20000)});if(r.status===429&&retry){const seconds=Math.min(20,Math.max(5,Number(r.headers.get('retry-after'))||5));await new Promise(done=>setTimeout(done,seconds*1000));return this.api(path,body,false);}if(!r.ok){const e=Error('mybox_'+r.status+'_'+path.split('?')[0].split('/').slice(0,3).join('_'));e.status=r.status;throw e;}return r.json();}
 async folder(create=false){
  if(this.parent)return this.parent;
  const hint=await this.directoryStore?.get();
  if(hint){
   const root=await this.api('drive/resources/'+encodeURIComponent(hint.rootId));
   const top=await this.api('drive/resources/'+encodeURIComponent(hint.rootParentId));
   const managed=await this.api('drive/resources/'+encodeURIComponent(hint.managedId));
   if(root.type!=='folder'||root.name!=='물건사진'||root.parentId!==hint.rootParentId||top.type!=='folder'||top.name!=='광장지인 공동물건장'||top.parentId!==hint.topParentId||managed.type!=='folder'||managed.name!==MANAGED||managed.parentId!==hint.rootId)throw Error('managed_scope');
   this.parent=hint.managedId;return this.parent;
  }
  const data=await this.api('search/resources/folders?'+new URLSearchParams({path:MANAGED_ROOT,count:'20'}));
  const root=data.resources?.find(x=>[MANAGED_ROOT,MANAGED_ROOT.slice(0,-1)].includes(x.path));if(!root?.resourceId)throw Error('managed_root_missing');
  const find=async()=>{const d=await this.api('search/resources/folders?'+new URLSearchParams({path:MANAGED_ROOT+MANAGED+'/',count:'20'}));return d.resources?.find(x=>x.name===MANAGED&&x.parentId===root.resourceId&&[MANAGED_ROOT+MANAGED,MANAGED_ROOT+MANAGED+'/'].includes(x.path));};
  let folder=await find();if(!folder&&create){try{await this.api('drive/folders',{parentId:root.resourceId,folderName:MANAGED});}catch(e){if(e.status!==409)throw e;}folder=await find();}
  if(!folder)return null;
  // Verify the direct parent; a moved managed folder must never expand our scope.
  const current=await this.api('drive/resources/'+encodeURIComponent(folder.resourceId));if(current.type!=='folder'||current.parentId!==root.resourceId||current.name!==MANAGED)throw Error('managed_scope');
  if(this.directoryStore){const rootInfo=await this.api('drive/resources/'+encodeURIComponent(root.resourceId)),top=await this.api('drive/resources/'+encodeURIComponent(rootInfo.parentId));if(rootInfo.name!=='물건사진'||top.name!=='광장지인 공동물건장')throw Error('managed_scope');await this.directoryStore.set({rootId:root.resourceId,rootParentId:rootInfo.parentId,topParentId:top.parentId,managedId:folder.resourceId});}
  this.parent=folder.resourceId;return folder.resourceId;
 }
 async find(key,create=false){const name=objectName(key),parent=await this.folder(create);if(!parent)return {name,parent:null,file:null};
  if(this.list)return {name,parent,file:this.list.find(x=>x.name===name&&x.parentId===parent&&x.type==='file')||null};
  const matches=[],all=[];let cursor=null;
  do{const params=new URLSearchParams({count:'200',sort:'name,asc'});if(cursor)params.set('cursor',cursor);const d=await this.api('drive/folders/'+encodeURIComponent(parent)+'/resources?'+params);if(!Array.isArray(d.resources))throw Error('managed_listing');all.push(...d.resources);matches.push(...d.resources.filter(x=>x.name===name&&x.parentId===parent&&x.type==='file'));const next=d.responseMetaData?.nextCursor;if(next&&next===cursor)throw Error('managed_cursor');cursor=next||null;}while(cursor);
  this.list=all;
  if(matches.length>1)throw Error('managed_duplicate');return {name,parent,file:matches[0]||null};}

 async bytes(file,parent){const item=await this.api('drive/resources/'+encodeURIComponent(file.resourceId));if(item.type!=='file'||item.parentId!==parent||item.name!==file.name)throw Error('managed_changed');
  const d=await this.api('drive/files/'+encodeURIComponent(file.resourceId)+'/download');const r=await this.fetcher(storageURL(d.downloadUrl),{redirect:'error',signal:AbortSignal.timeout(45000)});if(!r.ok)throw Error('mybox_read_'+r.status);return r;}
 async downloadTicket(key){
  const f=await this.find(key);if(!f.file)throw Error('managed_missing');
  const item=await this.api('drive/resources/'+encodeURIComponent(f.file.resourceId));if(item.type!=='file'||item.parentId!==f.parent||item.name!==f.name)throw Error('managed_changed');
  const d=await this.api('drive/files/'+encodeURIComponent(f.file.resourceId)+'/download');
  if(!Number.isFinite(Number(d.expiresIn))||Number(d.expiresIn)<=0||Number(d.expiresIn)>600)throw Error('managed_expiry');
  return {url:storageURL(d.downloadUrl),expiresIn:Number(d.expiresIn)};
 }
 async webOpen(key){
  if(!/^documents\//.test(key))throw Error('managed_key');const f=await this.find(key);if(!f.file)throw Error('managed_missing');
  const item=await this.api('drive/resources/'+encodeURIComponent(f.file.resourceId));if(item.type!=='file'||item.parentId!==f.parent||item.name!==f.name)throw Error('managed_changed');
  const url=new URL('https://mybox.naver.com/main/web/my/doc-viewer');url.search=new URLSearchParams({resourceKey:f.parent,fileResourceKey:item.resourceId,downloadable:'true',editable:'true'}).toString();
  return {url:url.href,resourceId:item.resourceId,webEditable:Number(item.size)>0&&Number(item.size)<60*1024*1024};
 }
 async get(key,{managedOnly=false}={}){const f=await this.find(key);if(!f.file)return !managedOnly&&this.legacy?this.legacy.get(key):null;const r=await this.bytes(f.file,f.parent);return {body:r.body};}
 async put(key,content){const bytes=content instanceof Uint8Array?content:new Uint8Array(content),f=await this.find(key,true),hash=await sha256(bytes);
  const verify=async found=>{if(!found||Number(found.size)!==bytes.length)throw Error('mybox_verify_size');const r=await this.bytes(found,f.parent);if(await sha256(await r.arrayBuffer())!==hash)throw Error('mybox_verify_hash');};
  if(f.file){await verify(f.file);return {verified:true,alreadyPresent:true};}
  const d=await this.api('drive/files',{parentId:f.parent,fileName:f.name,fileSize:bytes.length,isOverwrite:false});
  const form=new FormData();form.set('Filedata',new Blob([bytes]),f.name);
  const uploaded=await this.fetcher(storageURL(d.uploadUrl),{method:'POST',body:form,redirect:'error',signal:AbortSignal.timeout(60000)});if(!uploaded.ok)throw Error('mybox_upload_'+uploaded.status);
  this.list=null;const found=await this.find(key);await verify(found.file);return {verified:true};
 }
}

// Only the server service role can read/write these directory hints. Hints never replace ancestry checks.
export function supabaseDirectory(url,serviceKey,fetcher=fetch){
 const headers={apikey:serviceKey,Authorization:'Bearer '+serviceKey,'Content-Type':'application/json'};
 return {async get(){const r=await fetcher(url+'/rest/v1/lm_storage_control?id=eq.1&select=directory',{headers,signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('managed_directory');return (await r.json())[0]?.directory||null;},async set(directory){const r=await fetcher(url+'/rest/v1/lm_storage_control?id=eq.1',{method:'PATCH',headers,body:JSON.stringify({directory}),signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('managed_directory');}};
}
