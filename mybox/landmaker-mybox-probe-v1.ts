const staff=new Set(["1314d753-e564-49e2-8fcc-725e3756fe2f","720d2c80-1ef1-4d7f-a015-e8862c85ad0c","87721c1c-258a-4013-a966-73d87e679ef8","9794449c-0b4f-40ce-a698-ecbb90a8626a"]);
const roots=["★매매물건","임대물건","물건사진"].map(x=>"/광장지인 공동물건장/"+x+"/");
Deno.serve(async req=>{
const reply=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
try {
if(req.method!=="POST")return reply({error:"method"},405);
const auth=req.headers.get("Authorization")||"";
if(!auth.startsWith("Bearer "))return reply({error:"auth"},401);
const u=await fetch(Deno.env.get("SUPABASE_URL")+"/auth/v1/user",{headers:{Authorization:auth,apikey:Deno.env.get("SUPABASE_ANON_KEY")||""}});
if(!u.ok)return reply({error:"auth"},401);
if(!staff.has((await u.json()).id))return reply({error:"forbidden"},403);
const token=Deno.env.get("MYBOX_ACCESS_TOKEN");
if(!token)return reply({error:"missing secret"},503);
const results=[];
for(const root of roots){
const params=new URLSearchParams({parentPath:root,category:root.includes("물건사진")?"image":"document",count:"20"});
const r=await fetch("https://open-api.mybox.naver.com/v1/search/resources/files?"+params,{headers:{Authorization:"Bearer "+token},redirect:"error",signal:AbortSignal.timeout(10000)});
if(!r.ok){results.push({folder:root,status:r.status});continue;}
const d=await r.json();
if(!Array.isArray(d.resources)){results.push({folder:root,status:502});continue;}
const safe=d.resources.filter((x:Record<string,unknown>)=>typeof x.path==="string"&&x.path.startsWith(root)&&!x.path.split("/").some(p=>p===".."||p==="."));
results.push({folder:root,status:200,sampleCount:safe.length,rejectedCount:d.resources.length-safe.length,hasMore:!!d.responseMetaData?.nextCursor});
}
return reply({readOnly:true,results});
}catch{return reply({error:"probe failed"},502);}
});