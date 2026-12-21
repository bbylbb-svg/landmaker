// NAVER storage deployment entry. No files are saved in the Edge Function filesystem.
import {createDocumentHandler} from '../../../document-service/worker.mjs';
import {NcloudStorage} from '../../../photo-service/ncloud-storage.mjs';
import {MyboxStorage,supabaseDirectory} from '../../../storage-service/mybox-storage.mjs';
const handler=createDocumentHandler();
Deno.serve(async(request:Request)=>{
 try{
  // The hosted gateway can remove /functions/v1 before invoking Deno.
  // Normalize only the three supported routes; generated links retain the public path.
  const publicURL=new URL(request.url);
  const projectURL=new URL(Deno.env.get('SUPABASE_URL')||'');
  publicURL.protocol=projectURL.protocol;publicURL.host=projectURL.host;
  const route=publicURL.pathname.match(/^\/(?:landmaker-documents\/)?(api|upload|download)$/);
  if(route)publicURL.pathname='/functions/v1/landmaker-documents/'+route[1];
  request=new Request(publicURL,request);
  let legacy=null;try{legacy=new NcloudStorage({accessKey:Deno.env.get('NCLOUD_PHOTO_ACCESS_KEY'),secretKey:Deno.env.get('NCLOUD_PHOTO_SECRET_KEY'),bucket:Deno.env.get('NCLOUD_PHOTO_BUCKET')});}catch{}
  const env={
   SUPABASE_URL:Deno.env.get('SUPABASE_URL'),
   SUPABASE_PUBLISHABLE_KEY:Deno.env.get('SUPABASE_ANON_KEY'),
   SUPABASE_SERVICE_KEY:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
   TICKET_SECRET:Deno.env.get('LM_PHOTO_TICKET_SECRET'),
   ALLOWED_ORIGINS:Deno.env.get('LM_PHOTO_ALLOWED_ORIGINS')||'',
   API_BASE_PATH:'/functions/v1/landmaker-documents',
   PHOTOS:new MyboxStorage({token:Deno.env.get('MYBOX_ACCESS_TOKEN'),legacy,directoryStore:supabaseDirectory(Deno.env.get('SUPABASE_URL'),Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'))})
  };
  return await handler(request,env);
 }catch{return new Response(JSON.stringify({error:'문서 저장소 연결 준비 중입니다.'}),{status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});}
});
