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
test("settings changes are serialized so concurrent saves cannot duplicate notifications",async()=>{
 let unblock:()=>void=()=>{};const waiting=new Promise<void>(r=>{unblock=r;});
 const first=settingsChange(async()=>{await waiting;return true;});await new Promise(r=>setTimeout(r,20));
 try{await assert.rejects(()=>settingsChange(async()=>true),/Another queue or schedule/);}finally{unblock();await first;}
});
test("opening the setup page or submitting a weak password never consumes the email token",async()=>{
 const old=fetch;let calls=0;globalThis.fetch=async()=>{calls++;throw Error("Unexpected provider request");};
 try{assert.equal((await setupStatus(new Request("http://localhost:3000/api/invitations"))).status,200);const response=await setupAction(new Request("http://localhost:3000/api/invitations",{method:"POST",headers:{Origin:"http://localhost:3000","Content-Type":"application/json"},body:JSON.stringify({action:"verify",tokenHash:"h".repeat(64),type:"invite",password:"short"})}));assert.equal(response.status,400);assert.equal(calls,0);}finally{globalThis.fetch=old;}
});
