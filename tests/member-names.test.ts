import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {namedMembers,resolveMemberNames} from "../lib/member-names";
import {saveTokens} from "../lib/goto";
import {preview} from "../lib/operations";
import {GET as control} from "../app/api/control/route";
import {encrypt} from "../lib/security";
process.env.STORAGE_BACKEND="sqlite";delete process.env.NETLIFY;delete process.env.SITE_ID;
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"nts-member-name-tests-"));process.env.GOTO_MODE="live";process.env.GOTO_ACCOUNT_KEY="111";process.env.TOKEN_ENCRYPTION_KEY="ab".repeat(32);
const first="5277010418967541911",second="5277010418967541912";
test("name joins preserve exact int64 keys, roster order and current membership",()=>{
 const members=[{userKey:second},{userKey:first}];
 const joined=namedMembers(members,[{userKey:first,name:"First person"},{userKey:second,name:"Second person"},{userKey:"999",name:"Logged-out person"}]);
 assert.deepEqual(joined,[{userKey:second,name:"Second person"},{userKey:first,name:"First person"}]);assert.deepEqual(members,[{userKey:second},{userKey:first}]);
});
test("roster and preview share cached paginated names, separated by GoTo account",async()=>{
 await saveTokens({access_token:"test",expires_in:3600});const old=fetch;let requests=0;
 globalThis.fetch=async input=>{requests++;const next=new URL(String(input)).searchParams.get("offset")==="1";return new Response(next?' {"results":[{"key":5277010418967541912,"firstName":"Second","lastName":"Person"}],"total":2}':'{"results":[{"key":5277010418967541911,"firstName":"First","lastName":"Person"}],"total":2}');};
 try{
  const members=[{userKey:second},{userKey:first}];let roster=await resolveMemberNames(members);assert.deepEqual(roster.members.map(m=>m.name),["Second Person","First Person"]);assert.equal(roster.warning,undefined);assert.equal(requests,2);
  roster=await resolveMemberNames(members);assert.equal(requests,2);
  const plan=await preview("queue",{queues:async()=>[{id:"queue",name:"Test",extensionNumber:"180",type:"BASIC"}],members:async()=>members,membership:async()=>{throw Error("No membership changes expected");}});assert.deepEqual(plan.members,roster.members);assert.equal(requests,2);
  process.env.GOTO_ACCOUNT_KEY="222";await resolveMemberNames(members);assert.equal(requests,4);
 }finally{globalThis.fetch=old;}
});
test("directory failures keep the live roster and expose a separate name warning",async()=>{
 process.env.GOTO_ACCOUNT_KEY="333";const old=fetch;globalThis.fetch=async()=>new Response("{}",{status:403});const members=[{userKey:first},{userKey:"unresolved",name:"Provider name"}];
 try{const result=await resolveMemberNames(members);assert.deepEqual(result.members,members);assert.match(result.warning||"",/directory permissions/);}finally{globalThis.fetch=old;}
});
test("the dashboard API returns resolved names with the live roster",async()=>{
 process.env.GOTO_ACCOUNT_KEY="111";process.env.AUTH_PROVIDER="supabase";process.env.SUPABASE_URL="https://example.supabase.co";process.env.SUPABASE_PUBLISHABLE_KEY="test";
 const old=fetch;globalThis.fetch=async(input,init)=>{const url=String(input);assert.equal(init?.method||"GET","GET");if(url.includes("/auth/v1/user"))return Response.json({id:"viewer"});if(url.includes("/app_operators"))return Response.json([{user_id:"viewer",role:"viewer",enabled:true}]);if(url.includes("/users"))return Response.json({items:[{userKey:second},{userKey:first}]});return Response.json({items:[{id:"queue",name:"Test",extensionNumber:"180",type:"BASIC"}]});};
 try{const response=await control(new Request("http://localhost:3000/api/control",{headers:{Cookie:`nts_supabase=${encrypt({access:"test"})}`}}));assert.equal(response.status,200);const result=await response.json();assert.deepEqual(result.members.map((m:{name:string})=>m.name),["Second Person","First Person"]);assert.equal(result.readError,undefined);assert.equal(result.nameWarning,undefined);}finally{globalThis.fetch=old;}
});
