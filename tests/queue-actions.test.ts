import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {validateQueueActionOptions,actionConfirmation} from "../lib/queue-actions";
import {validateSchedule,due,schedulesConflict,scheduleFingerprint} from "../lib/schedule";
import {preview,execute} from "../lib/operations";
import {put,get} from "../lib/db";
import {runScheduledJob,type Job} from "../lib/cloud-scheduler";
import type {QueueProvider} from "../lib/goto";
process.env.STORAGE_BACKEND="sqlite";delete process.env.NETLIFY;delete process.env.SITE_ID;process.env.GOTO_MODE="demo";process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"nts-queue-actions-"));
const base={id:"schedule",label:"Test",time:"13:05",days:[1,2,3,4,5],queueIds:["q"],enabled:true};
function fake(initial:string[]){const roster=new Set(initial),calls:{key:string;login:boolean}[]=[];const provider:QueueProvider={queues:async()=>[{id:"q",name:"Test queue",extensionNumber:"180",type:"BASIC"}],members:async()=>[...roster].map(userKey=>({userKey})),membership:async(_,key,login)=>{calls.push({key,login});if(login)roster.add(key);else roster.delete(key);}};return {provider,roster,calls};}
test("legacy schedules explicitly default to logout-all; toggle and empty target actions are rejected",()=>{
 assert.equal(validateSchedule(base).queueAction,"logout_all");assert.equal(actionConfirmation({},"180"),"LOG OUT 180");assert.equal(actionConfirmation({queueAction:"login_selected"},"180"),"LOG IN 180");
 assert.throws(()=>validateQueueActionOptions({queueAction:"toggle" as never}),/explicit/);assert.throws(()=>validateQueueActionOptions({queueAction:"login_selected"}),/at least one/);assert.throws(()=>validateQueueActionOptions({queueAction:"logout_selected",userKeys:["a"],excludedUserKeys:["b"]}),/does not match/);
});
test("logout-all keeps exclusions and agents who join after preview",async()=>{
 const f=fake(["a","b"]),plan=await preview("q",f.provider,{queueAction:"logout_all",excludedUserKeys:["b"]});assert.deepEqual(plan.members.map(m=>m.userKey),["a"]);f.roster.add("later");await execute(plan.id,"test",f.provider);assert.deepEqual([...f.roster].sort(),["b","later"]);assert.deepEqual(f.calls,[{key:"a",login:false}]);
});
test("selected logout never touches unselected agents or later arrivals",async()=>{
 const f=fake(["a","b"]),plan=await preview("q",f.provider,{queueAction:"logout_selected",userKeys:["a","later"]});f.roster.add("later");await execute(plan.id,"test",f.provider);assert.deepEqual([...f.roster].sort(),["b","later"]);
});
test("selected login has a fixed desired state, skips already-in agents and cannot replay",async()=>{
 const f=fake(["a"]),plan=await preview("q",f.provider,{queueAction:"login_selected",userKeys:["a","b"]});const run=await execute(plan.id,"test",f.provider);assert.equal(run.status,"complete");assert.deepEqual(run.outcomes.map(o=>o.status),["already_in","verified_in"]);assert.deepEqual(f.calls,[{key:"b",login:true}]);f.roster.delete("b");await assert.rejects(()=>execute(plan.id,"test",f.provider),/already been executed/);assert.equal(f.roster.has("b"),false);
});
test("one-date schedules normalize weekday and run only on that Eastern date",()=>{
 const s=validateSchedule({...base,date:"2026-12-13"});assert.deepEqual(s.days,[0]);assert.equal(due(s,new Date("2026-12-13T18:05:00Z")),true);assert.equal(due(s,new Date("2026-12-20T18:05:00Z")),false);assert.throws(()=>validateSchedule({...base,date:"2026-02-30"}),/one-time date/);
});
test("conflicting same-minute actions are rejected while equivalent duplicates still deduplicate",()=>{
 const a=validateSchedule(base);const b=validateSchedule({...base,id:"other",queueAction:"login_selected",userKeys:["a"]});assert.equal(schedulesConflict(a,b),true);assert.equal(schedulesConflict(a,{...b,time:"13:06"}),false);assert.equal(schedulesConflict(a,{...a,id:"equivalent"}),false);assert.equal(schedulesConflict({...a,date:"2026-12-14",days:[1]},{...b,date:"2026-12-21",days:[1]}),false);
});
test("a background job cannot execute a different action after its schedule is edited",async()=>{
 process.env.QUEUE_WORKER_ENABLED="true";const schedule=validateSchedule(base);await put("schedules",schedule.id,schedule);const job:Job={id:"revision-job",queueId:"q",scheduleId:schedule.id,scheduleFingerprint:scheduleFingerprint(schedule),scheduledAt:new Date().toISOString(),status:"pending"};await put("jobs",job.id,job);await put("schedules",schedule.id,{...schedule,queueAction:"login_selected",userKeys:["a"]});await runScheduledJob(job.id);const saved=await get<Job>("jobs",job.id);assert.equal(saved?.status,"missed");assert.match(saved?.detail||"",/settings changed/);process.env.QUEUE_WORKER_ENABLED="false";
});
