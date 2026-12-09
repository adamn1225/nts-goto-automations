import {config as load} from "dotenv";
import {randomUUID,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
load({path:".env.production",override:true,quiet:true});
async function main(){
 const {adminRequest}=await import("../lib/supabase");const {config}=await import("../lib/config");const origin=(await config()).origin;
 const email=`codex-hosted-check-${randomUUID()}@ntslogistics.com`,password=`Verify!${randomBytes(30).toString("base64url")}`;let id:string|undefined;
 const cookies=(r:Response)=>r.headers.getSetCookie().map(c=>c.split(";")[0]);
 async function post(path:string,body:unknown,cookie=""){return fetch(origin+path,{method:"POST",headers:{Origin:origin,Cookie:cookie,"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});}
 try{
  const generated=await adminRequest("/auth/v1/admin/generate_link",{method:"POST",body:JSON.stringify({type:"invite",email})});assert.ok(generated.ok);const link=await generated.json();id=link.id;
  const granted=await adminRequest("/rest/v1/app_operators",{method:"POST",body:JSON.stringify({user_id:id,display_name:"Temporary hosted verification",role:"viewer",enabled:true,invited_at:new Date().toISOString()})});assert.ok(granted.ok);
  const verify=await post("/api/invitations",{action:"verify",tokenHash:link.hashed_token,type:"invite",password});assert.equal(verify.status,200,"Deployed invitation verification failed.");const setup=cookies(verify).find(c=>c.startsWith("nts_setup="));assert.ok(setup);
  assert.equal((await fetch(origin+"/api/control",{headers:{Cookie:setup}})).status,401);
  const completed=await post("/api/invitations",{action:"password",password},setup);assert.equal(completed.status,200,"Deployed password completion failed.");const session=cookies(completed).find(c=>c.startsWith("nts_supabase="));assert.ok(session);
  const dashboard=await fetch(origin+"/api/control",{headers:{Cookie:session},signal:AbortSignal.timeout(30000)});assert.equal(dashboard.status,200);const data=await dashboard.json();assert.equal(data.operator.role,"viewer");assert.equal(data.canManageGoTo,false);assert.ok(data.queues.length>0);
  assert.equal((await fetch(origin+"/api/operators",{headers:{Cookie:session}})).status,400);
  assert.equal((await fetch(origin+"/api/oauth/start",{headers:{Cookie:session}})).status,400);
  for(const address of [email,email.replace("@ntslogistics.com","@nationwidetransportservices.com")])assert.equal((await post("/api/session",{email:address,password})).status,200,"Deployed alias login failed.");
  console.log(`Hosted password setup and both-domain sign-in passed. Viewer read ${data.queues.length} live queues and could not manage operators or GoTo. No email delivered or GoTo membership change sent.`);
 }finally{if(id){const deleted=await adminRequest(`/auth/v1/admin/users/${id}`,{method:"DELETE"});assert.ok(deleted.ok,"Temporary hosted account cleanup failed.");}}
}
main().catch(e=>{console.error(e instanceof Error?e.message:"Hosted email onboarding verification failed.");process.exit(1);});
