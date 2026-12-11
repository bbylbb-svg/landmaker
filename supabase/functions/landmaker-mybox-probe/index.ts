// Read-only, employee-only diagnostic. Never accepts an arbitrary MYBOX path or URL.
const staff = new Set(['1314d753-e564-49e2-8fcc-725e3756fe2f','720d2c80-1ef1-4d7f-a015-e8862c85ad0c','87721c1c-258a-4013-a966-73d87e679ef8','9794449c-0b4f-40ce-a698-ecbb90a8626a']);
const roots = ['★매매물건','임대물건','물건사진'].map(x => '/광장지인 공동물건장/' + x + '/');
const origin = 'https://bbylbb-svg.github.io';
const headers = {'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info','Access-Control-Allow-Methods':'POST,OPTIONS','Vary':'Origin'};
function safePath(path,root){return typeof path === 'string' && path.startsWith(root) && !/[\\\u0000-\u001f%]/.test(path) && !path.split('/').some(x => x === '.' || x === '..');}
Deno.serve(async req => {
 const reply = (data,status=200) => new Response(JSON.stringify(data),{status,headers});
 if(req.headers.get('Origin') && req.headers.get('Origin') !== origin)return reply({error:'origin'},403);
 if(req.method === 'OPTIONS')return new Response(null,{status:204,headers});
 if(req.method !== 'POST')return reply({error:'method'},405);
 try {
  const auth=req.headers.get('Authorization')||'';
  if(!auth.startsWith('Bearer '))return reply({error:'auth'},401);
  const user=await fetch(Deno.env.get('SUPABASE_URL')+'/auth/v1/user',{headers:{Authorization:auth,apikey:Deno.env.get('SUPABASE_ANON_KEY')||''},signal:AbortSignal.timeout(10000)});
  if(!user.ok)return reply({error:'auth'},401);
  if(!staff.has((await user.json()).id))return reply({error:'forbidden'},403);
  let body;try{body=await req.json();}catch{return reply({error:'invalid_json'},400);}
  if(!body || typeof body !== 'object' || Array.isArray(body))return reply({error:'invalid_request'},400);
  const root=roots[body.root];
  if(!Number.isInteger(body.root)||!root)return reply({error:'invalid_root'},400);
  if(body.cursor !== undefined && (typeof body.cursor !== 'string'||body.cursor.length>8192))return reply({error:'invalid_cursor'},400);
  const token=Deno.env.get('MYBOX_ACCESS_TOKEN');
  if(!token)return reply({error:'missing_secret'},503);
  async function read(endpoint,params){
   const response=await fetch('https://open-api.mybox.naver.com/v1/'+endpoint+'?'+params,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(15000)});
   if(!response.ok)return {ok:false,status:response.status};
   let data;try{data=await response.json();}catch{return {ok:false,status:502};}
   // resources is optional in the official schema; an empty result may omit it.
   if(data.resources!==undefined&&!Array.isArray(data.resources))return {ok:false,status:502};
   if(data.responseMetaData?.nextCursor!==undefined&&typeof data.responseMetaData.nextCursor!=='string')return {ok:false,status:502};
   return {ok:true,data};
  }
  const folder=await read('search/resources/folders',new URLSearchParams({path:root,count:'20'}));
  if(!folder.ok)return reply({error:'mybox_folder',upstreamStatus:folder.status},502);
  const exists=(folder.data.resources||[]).some(x=>x.path===root||x.path===root.slice(0,-1));
  if(!exists)return reply({error:'folder_not_found',root},404);
  // A date condition searches every category, including files classified as "etc".
  const params=new URLSearchParams({parentPath:root,startDate:'1970-01-01T00:00:00+00:00',dateField:'created',count:'200'});
  if(body.cursor)params.set('cursor',body.cursor);
  const page=await read('search/resources/files',params);
  if(!page.ok)return reply({error:'mybox_files',upstreamStatus:page.status},502);
  const resources=page.data.resources||[];
  if(resources.some(x=>!safePath(x.path,root)||typeof x.resourceId!=='string'||typeof x.name!=='string'))return reply({error:'unsafe_or_invalid_response'},502);
  const nextCursor=page.data.responseMetaData?.nextCursor||null;
  if(nextCursor && nextCursor===body.cursor)return reply({error:'repeated_cursor'},502);
  return reply({readOnly:true,root,checkedAt:new Date().toISOString(),resources:resources.map(x=>({resourceId:x.resourceId,name:x.name,path:x.path,parentId:x.parentId,parentPath:x.parentPath,category:x.category,size:x.size,modifiedAt:x.modifiedAt})),nextCursor,complete:!nextCursor});
 } catch {return reply({error:'probe_failed'},502);}
});
