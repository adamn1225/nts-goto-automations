import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {queueTools} from "../lib/queue-tools";
import {saveTokens} from "../lib/goto";
process.env.STORAGE_BACKEND="sqlite";delete process.env.NETLIFY;delete process.env.SITE_ID;process.env.GOTO_MODE="live";process.env.GOTO_ACCOUNT_KEY="777";process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"nts-queue-tools-"));process.env.TOKEN_ENCRYPTION_KEY="a".repeat(64);
const query=(view:string)=>new URLSearchParams({queueId:"q",view,start:"2026-12-01T00:00:00Z",end:"2026-12-02T00:00:00Z"});
test("metrics are read-query POSTs with pagination and selected queue filtering, preserving zero counts",async()=>{
 await saveTokens({access_token:"test",expires_in:3600,scope:"queue-caller.v1.read"});const old=fetch;let body:Record<string,unknown>={};globalThis.fetch=async(input,init)=>{const url=String(input);if(url.includes("call-queues"))return Response.json({items:[{id:"q",name:"Test",extensionNumber:"180",type:"BASIC"}]});assert.ok(url.endsWith("/queue-metrics"));assert.equal(init?.method,"POST");body=JSON.parse(String(init?.body));return Response.json({nextPageMarker:"more",items:[{startTime:"2026-12-01T00:00:00Z",queueMetricsItems:[{queueId:"q",totalCalls:0},{queueId:"other",totalCalls:99}]}]});};
 try{const data=await queueTools(query("metrics")) as {items:{queueMetricsItems:{queueId:string;totalCalls:number}[]}[];nextPageMarker:string};assert.equal(data.items[0].queueMetricsItems.length,1);assert.equal(data.items[0].queueMetricsItems[0].totalCalls,0);assert.equal(data.nextPageMarker,"more");assert.ok(!("queueIds"in body));}finally{globalThis.fetch=old;}
});
test("historical agent status checks its specific scope and sends queue/agent filters",async()=>{
 await saveTokens({access_token:"test",expires_in:3600,scope:"cc-analytics.v1.agent-status.read"});const old=fetch;globalThis.fetch=async(input,init)=>{if(String(input).includes("call-queues"))return Response.json({items:[{id:"q",name:"Test",extensionNumber:"180",type:"BASIC"}]});const body=JSON.parse(String(init?.body));assert.deepEqual(body.queueIds,["q"]);assert.deepEqual(body.agentIds,["agent-a"]);return Response.json({items:[{queueId:"q",agentId:"agent-a",superstate:"PAUSED",duration:0}]});};
 try{const params=query("agents");params.set("agentIds","agent-a");const result=await queueTools(params) as {items:{superstate:string}[]};assert.equal(result.items[0].superstate,"PAUSED");}finally{globalThis.fetch=old;}
});
test("an arbitrary queue ID is rejected before any extension or analytics request",async()=>{
 const old=fetch;let requests=0;globalThis.fetch=async()=>{requests++;return Response.json({items:[]});};try{await assert.rejects(()=>queueTools(query("metrics")),/connected account/);assert.equal(requests,1);}finally{globalThis.fetch=old;}
});
test("live queueMetricsPeriods response envelope is supported",async()=>{
 await saveTokens({access_token:"test",expires_in:3600,scope:"queue-caller.v1.read"});const old=fetch;globalThis.fetch=async input=>String(input).includes("call-queues")?Response.json({items:[{id:"q",name:"Test",extensionNumber:"180",type:"BASIC"}]}):Response.json({queueMetricsPeriods:[{startTime:"2026-12-01T00:00:00Z",queueMetricsItems:[{queueId:"q",totalCalls:3}]}]});
 try{const result=await queueTools(query("metrics")) as {items:{queueMetricsItems:{totalCalls:number}[]}[]};assert.equal(result.items[0].queueMetricsItems[0].totalCalls,3);}finally{globalThis.fetch=old;}
});
test("queue extension listing remains visible when the provider's detailed lookup returns 404",async()=>{
 const old=fetch;globalThis.fetch=async(input,init)=>{assert.equal(init?.method||"GET","GET");const url=String(input);if(url.endsWith("/extensions/ext"))return new Response("{}",{status:404});if(url.includes("/extensions?"))return Response.json({items:[{id:"ext",accountKey:"777",number:"180",name:"Test",type:"CALL_QUEUE",omitFromDirectories:false}]});if(url.endsWith("/q/users"))return Response.json({items:[]});return Response.json({items:[{id:"q",name:"Test",extensionNumber:"180",type:"BASIC"}]});};
 try{const result=await queueTools(query("details")) as unknown as {extension:{type:string;omitFromDirectories:boolean};extensionError:string};assert.equal(result.extension.type,"CALL_QUEUE");assert.equal(result.extension.omitFromDirectories,false);assert.match(result.extensionError,/Showing listed metadata/);}finally{globalThis.fetch=old;}
});
