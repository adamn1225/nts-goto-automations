import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {POST as change} from "../app/api/control/route";
import {GET as setupStatus,POST as setupAction} from "../app/api/invitations/route";
import {put,get} from "../lib/db";
import {encrypt} from "../lib/security";
import {settingsChange} from "../lib/settings-change";
process.env.STORAGE_BACKEND="sqlite";delete process.env.NETLIFY;delete process.env.SITE_ID;
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"nts-notification-tests-"));process.env.GOTO_MODE="live";process.env.GOTO_ACCOUNT_KEY="777";
process.env.AUTH_PROVIDER="supabase";process.env.SUPABASE_URL="https://example.supabase.co";process.env.SUPABASE_PUBLISHABLE_KEY="p";process.env.SUPABASE_SECRET_KEY="sb_secret_test";
process.env.TOKEN_ENCRYPTION_KEY="a".repeat(64);process.env.APP_URL="http://localhost:3000";process.env.GOTO_ENABLE_WRITES="true";process.env.GOTO_ALLOWED_QUEUE_IDS="";
process.env.SENDGRID_API_KEY="test";process.env.SENDGRID_FROM_EMAIL="notifications@ntslogistics.com";
const queues=[{id:"one",name:"First queue",extensionNumber:"101",type:"BASIC"},{id:"two",name:"Second queue",extensionNumber:"102",type:"BASIC"}];
const request=(payload:unknown)=>new Request("http://localhost:3000/api/control",{method:"POST",headers:{Origin:"http://localhost:3000",Cookie:`nts_supabase=${encrypt({access:"test"})}`,"Content-Type":"application/json"},body:JSON.stringify(payload)});
test("a bulk queue change sends one summary per administrator, repeated saves send nothing, and mail failures keep the change",async()=>{
 await put("oauth","tokens",encrypt({access:"goto-test",expires:Date.now()+3600000,scope:""}));
 const old=fetch;const messages:{subject:string;personalizations:{to:{email:string}[]}[];content:{value:string}[]}[]=[];let rejectMail=false;
 globalThis.fetch=async(input,init)=>{
  const url=String(input);
  if(url.includes("sendgrid")){messages.push(JSON.parse(String(init?.body)));return new Response(null,{status:rejectMail?503:202});}
  if(url.includes("api.goto.com")){assert.equal(init?.method||"GET","GET");return Response.json({items:queues});}
  if(url.includes("/auth/v1/user"))return Response.json({id:"admin-one"});
  if(url.includes("/admin/users?"))return Response.json({users:[{id:"admin-one",email:"first@ntslogistics.com"},{id:"admin-two",email:"second@ntslogistics.com"},{id:"viewer",email:"viewer@ntslogistics.com"},{id:"disabled",email:"disabled@ntslogistics.com"}]});
  if(url.includes("user_id=eq."))return Response.json([{user_id:"admin-one",role:"administrator",enabled:true}]);
  return Response.json([{user_id:"admin-one",role:"administrator",enabled:true},{user_id:"admin-two",role:"administrator",enabled:true},{user_id:"viewer",role:"viewer",enabled:true},{user_id:"disabled",role:"administrator",enabled:false}]);
 };
 try{
  let response=await change(request({action:"queue-access",queueIds:["one","two"],allowed:true}));assert.equal(response.status,200);assert.equal((await response.json()).changed,2);assert.equal(messages.length,1);assert.equal(messages[0].personalizations.length,2);assert.ok(messages[0].content[0].value.includes("First queue"));assert.ok(messages[0].content[0].value.includes("Second queue"));
  response=await change(request({action:"queue-access",queueIds:["one","two"],allowed:true}));assert.equal((await response.json()).changed,0);assert.equal(messages.length,1);
  const schedule={id:"test-notify",label:"Weekday close",time:"17:00",days:[1,2,3,4,5],queueIds:["one","two"],enabled:true};
  response=await change(request({action:"schedule",schedule}));assert.equal(response.status,200);assert.equal(messages.length,2);
  await change(request({action:"schedule",schedule}));assert.equal(messages.length,2);
  rejectMail=true;response=await change(request({action:"schedule",schedule:{...schedule,enabled:false}}));assert.equal(response.status,200);assert.ok((await response.json()).notification.includes("Change saved"));assert.equal((await get<{enabled:boolean}>("schedules",schedule.id))?.enabled,false);assert.equal(messages.length,3);
  response=await change(request({action:"schedule-delete",id:schedule.id}));assert.equal(response.status,200);assert.equal(await get("schedules",schedule.id),undefined);assert.equal(messages.length,4);
 }finally{globalThis.fetch=old;}
});
test("settings changes are serialized so concurrent saves cannot duplicate notifications",async()=>{
 let unblock:()=>void=()=>{};const waiting=new Promise<void>(r=>{unblock=r;});
 const first=settingsChange(async()=>{await waiting;return true;});await new Promise(r=>setTimeout(r,20));
 try{await assert.rejects(()=>settingsChange(async()=>true),/Another queue or schedule/);}finally{unblock();await first;}
});
test("opening the setup page or submitting a weak password never consumes the email token",async()=>{
 const old=fetch;let calls=0;globalThis.fetch=async()=>{calls++;throw Error("Unexpected provider request");};
 try{assert.equal((await setupStatus(new Request("http://localhost:3000/api/invitations"))).status,200);const response=await setupAction(new Request("http://localhost:3000/api/invitations",{method:"POST",headers:{Origin:"http://localhost:3000","Content-Type":"application/json"},body:JSON.stringify({action:"verify",tokenHash:"h".repeat(64),type:"invite",password:"short"})}));assert.equal(response.status,400);assert.equal(calls,0);}finally{globalThis.fetch=old;}
});
