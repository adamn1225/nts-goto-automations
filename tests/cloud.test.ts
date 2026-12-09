process.env.STORAGE_BACKEND="sqlite";delete process.env.NETLIFY;
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {integrationOwner,requireIntegrationOwner,canManageOperator} from "../lib/integration-owner";
import {cloudEnabled,netlifyRuntime} from "../lib/cloud-store";
import {validateConnection} from "../lib/validate-connection";
import {runScheduledJob} from "../lib/cloud-scheduler";
import {put,get} from "../lib/db";
import {encrypt} from "../lib/security";
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"nts-cloud-tests-"));process.env.GOTO_MODE="demo";
test("Netlify fails closed instead of using ephemeral SQLite",()=>{process.env.NETLIFY="true";assert.throws(()=>cloudEnabled(),/STORAGE_BACKEND/);delete process.env.NETLIFY;});
test("runtime Netlify detection uses SITE_ID without build-only variables",()=>{process.env.SITE_ID="test-site";assert.equal(netlifyRuntime(),true);assert.throws(()=>cloudEnabled(),/STORAGE_BACKEND/);process.env.STORAGE_BACKEND="supabase";process.env.GOTO_MODE="live";assert.throws(()=>cloudEnabled(),/deploy previews/);process.env.DEPLOYMENT_CONTEXT="production";assert.equal(cloudEnabled(),true);delete process.env.SITE_ID;delete process.env.DEPLOYMENT_CONTEXT;process.env.STORAGE_BACKEND="sqlite";process.env.GOTO_MODE="demo";});
test("integration ownership must be explicitly assigned",()=>{process.env.GOTO_INTEGRATION_OWNER_IDS="owner-id";assert.equal(integrationOwner("owner-id"),true);assert.equal(integrationOwner("other-admin"),false);process.env.GOTO_INTEGRATION_OWNER_IDS="";assert.equal(integrationOwner("owner-id"),false);});
test("other administrators cannot take over the owner by resetting their password",()=>{process.env.GOTO_INTEGRATION_OWNER_IDS="owner-id";assert.equal(canManageOperator("other-admin","owner-id"),false);assert.equal(canManageOperator("owner-id","owner-id"),true);assert.equal(canManageOperator("other-admin","colleague"),true);process.env.GOTO_INTEGRATION_OWNER_IDS="";});
test("another app administrator cannot replace GoTo; owner mutations require the app origin",async()=>{
 const old=fetch;process.env.AUTH_PROVIDER="supabase";process.env.SUPABASE_URL="https://example.supabase.co";process.env.SUPABASE_PUBLISHABLE_KEY="test";process.env.TOKEN_ENCRYPTION_KEY="a".repeat(64);process.env.APP_URL="http://localhost:3000";process.env.GOTO_INTEGRATION_OWNER_IDS="owner";
 let id="colleague";globalThis.fetch=async input=>String(input).includes("/auth/v1/user")?Response.json({id}):Response.json([{user_id:id,display_name:"Test",role:"administrator",enabled:true}]);
 const request=(origin:string)=>new Request("http://localhost:3000/api/accounts",{method:"POST",headers:{Origin:origin,Cookie:`nts_supabase=${encrypt({access:"test"})}`}});
 try{await assert.rejects(()=>requireIntegrationOwner(request("http://localhost:3000"),true),/designated integration owner/);id="owner";assert.equal((await requireIntegrationOwner(request("http://localhost:3000"),true)).id,"owner");await assert.rejects(()=>requireIntegrationOwner(request("https://other.invalid"),true),/Same-origin/);}finally{globalThis.fetch=old;process.env.AUTH_PROVIDER="local";}
});
test("live deploy previews cannot touch production operational state",()=>{process.env.NETLIFY="true";process.env.CONTEXT="deploy-preview";process.env.STORAGE_BACKEND="supabase";process.env.GOTO_MODE="live";try{assert.throws(()=>cloudEnabled(),/deploy previews/);}finally{delete process.env.NETLIFY;delete process.env.CONTEXT;process.env.STORAGE_BACKEND="sqlite";process.env.GOTO_MODE="demo";}});
test("invalid upstream permissions fail validation before saving tokens",async()=>{const old=fetch;globalThis.fetch=async()=>new Response(null,{status:403});try{await assert.rejects(()=>validateConnection("fake"),/existing connection was preserved/);}finally{globalThis.fetch=old;}});
test("duplicate background delivery never restarts a running or completed job",async()=>{for(const status of ["running","complete"]){const id=`job-${status}`;await put("jobs",id,{id,status,scheduledAt:new Date().toISOString()});await runScheduledJob(id);assert.equal((await get<{status:string}>("jobs",id))?.status,status);}});
test("old scheduled job is marked missed without contacting GoTo",async()=>{process.env.QUEUE_WORKER_ENABLED="true";await put("jobs","expired",{id:"expired",status:"pending",scheduledAt:new Date(Date.now()-300000).toISOString()});await runScheduledJob("expired");assert.equal((await get<{status:string}>("jobs","expired"))?.status,"missed");process.env.QUEUE_WORKER_ENABLED="false";});
