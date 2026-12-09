import {config as loadEnv} from "dotenv";
import {randomUUID} from "node:crypto";
loadEnv({path:".env.production",override:true,quiet:true});
async function main(){
 const {config}=await import("../lib/config");const {put,get,remove}=await import("../lib/db");
 const c=await config();if(process.env.STORAGE_BACKEND!=="supabase"||!c.origin.startsWith("https://"))throw Error("Production Supabase/HTTPS configuration required.");
 for(const [path,status]of [["/",200],["/api/session",200],["/api/control",401],["/api/oauth/start",401]] as const){const r=await fetch(c.origin+path,{signal:AbortSignal.timeout(20000)});if(r.status!==status)throw Error(`Unexpected HTTP status for ${path}.`);if(path==="/api/session"){const d=await r.json();if(d.provider!=="supabase"||d.mode!=="live")throw Error("Production authentication/mode mismatch.");}}
 const id=randomUUID();
 try{
  // An intentionally invalid job has no plan, actor or schedule. It cannot send GoTo requests.
  await put("jobs",id,{id,queueId:"deployment-verification",scheduledAt:new Date().toISOString(),status:"pending"});
  const r=await fetch(`${c.origin}/.netlify/functions/queue-run-background`,{method:"POST",headers:{Authorization:`Bearer ${process.env.SCHEDULER_SECRET}`,"Content-Type":"application/json"},body:JSON.stringify({id}),signal:AbortSignal.timeout(10000)});
  if(r.status!==202)throw Error("Background function did not accept the verification request.");
  for(let i=0;i<15;i++){const result=await get<{status:string;detail?:string}>("jobs",id);if(result?.status==="failed"&&result.detail==="Invalid manual reset job."){console.log("Deployment checks passed: live/Supabase mode, unauthenticated access denied, authenticated background dispatch and shared durable state. Verification job removed; no GoTo requests sent.");return;}await new Promise(r=>setTimeout(r,1000));}
  throw Error("Background function did not update the verification job; inspect function environment/logs.");
 }finally{await remove("jobs",id);}
}
main().catch(e=>{console.error(e instanceof Error?e.message:"Deployment verification failed.");process.exit(1);});
