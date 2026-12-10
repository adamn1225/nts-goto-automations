import {randomUUID} from "node:crypto";
import {cloud} from "./cloud-store";
import {config,assertWritable} from "./config";
import {bucket,schedules,list,get,put,lease,release,audit} from "./db";
import {due,easternParts,scheduleFingerprint} from "./schedule";
import {preview,execute} from "./operations";
import type {Plan} from "./types";
export type Job={id:string;queueId:string;scheduleId?:string;scheduleFingerprint?:string;planId?:string;actor?:string;scheduledAt:string;status:"pending"|"running"|"complete"|"failed"|"missed";runId?:string;detail?:string};
export async function dispatchJob(id:string){
 const secret=process.env.SCHEDULER_SECRET;if(!secret||secret.length<32)throw new Error("Set a strong SCHEDULER_SECRET before dispatching resets.");
 const response=await fetch(`${(await config()).origin}/.netlify/functions/queue-run-background`,{method:"POST",headers:{Authorization:`Bearer ${secret}`,"Content-Type":"application/json"},body:JSON.stringify({id}),signal:AbortSignal.timeout(5000),redirect:"error"});
 if(!response.ok)throw new Error(`Background dispatch failed (${response.status}). Inspect Activity before retrying.`);
}
export async function enqueueManual(plan:Plan,actor:string){
 if(plan.expiresAt<Date.now())throw new Error("Preview expired. Refresh the roster and preview again.");
 await assertWritable(plan.queue.id);
 const job:Job={id:plan.id,queueId:plan.queue.id,planId:plan.id,actor,scheduledAt:new Date().toISOString(),status:"pending"};
 const inserted=await cloud<boolean>("rpc/ops_enqueue",{method:"POST",body:JSON.stringify({p_id:await bucket(`manual:${plan.id}`),p_bucket:await bucket("jobs"),p_job_id:plan.id,p_value:job})});
 if(!inserted){const previous=await get<Job>("jobs",plan.id);if(previous?.status!=="pending")return {id:plan.id,status:previous?.status||"already_queued"};}
 await dispatchJob(plan.id);return {id:plan.id,status:"queued"};
}
export async function schedulerTick(now=new Date()){
 const enabled=process.env.QUEUE_WORKER_ENABLED==="true";
 if(enabled){
  const c=await config();if(!c.account)throw new Error("Scheduler has no selected GoTo account.");
  await put("meta","worker",{at:now.toISOString(),kind:"netlify"});
  for(const s of (await schedules()).filter(s=>due(s,now)))for(const queueId of s.queueIds){
   const local=easternParts(now),id=randomUUID();const job:Job={id,queueId,scheduleId:s.id,scheduleFingerprint:scheduleFingerprint(s),scheduledAt:now.toISOString(),status:"pending"};
   await cloud("rpc/ops_enqueue",{method:"POST",body:JSON.stringify({p_id:await bucket(`${local.date}:${s.time}:${queueId}`),p_bucket:await bucket("jobs"),p_job_id:id,p_value:job})});
  }
 }
 // Manual jobs may run while automatic schedules are disabled.
 const jobs=(await list<Job>("jobs")).filter(j=>j.status==="pending").slice(0,20);
 await Promise.allSettled(jobs.map(async job=>{
  if(Date.now()-Date.parse(job.scheduledAt)>90000){await put("jobs",job.id,{...job,status:"missed",detail:"Dispatch deadline elapsed; no membership change sent."});return;}
  try{await dispatchJob(job.id);}catch{await audit("scheduler.dispatch_failed",`Job ${job.id}; inspect dispatch configuration.`);}
 }));
}
export async function runScheduledJob(id:string){
 const owner=await lease(`job:${id}`,900000);if(!owner)return;
 try{
  let scheduledOptions:import("./queue-actions").QueueActionOptions={};
  const job=await get<Job>("jobs",id);if(!job||job.status!=="pending")return;
  if(Date.now()-Date.parse(job.scheduledAt)>90000){await put("jobs",id,{...job,status:"missed"});return;}
  if(job.scheduleId){
   const schedule=(await schedules()).find(s=>s.id===job.scheduleId);
   if(process.env.QUEUE_WORKER_ENABLED!=="true"||!schedule?.enabled||!schedule.queueIds.includes(job.queueId)){await put("jobs",id,{...job,status:"missed",detail:"Schedule disabled or queue removed."});return;}
   if((job.scheduleFingerprint&&job.scheduleFingerprint!==scheduleFingerprint(schedule))||(!job.scheduleFingerprint&&(schedule.queueAction&&schedule.queueAction!=="logout_all"||schedule.userKeys?.length||schedule.excludedUserKeys?.length))){await put("jobs",id,{...job,status:"missed",detail:"Schedule settings changed after dispatch."});return;}
   scheduledOptions=schedule;
  }else if(!job.planId||!job.actor){await put("jobs",id,{...job,status:"failed",detail:"Invalid manual reset job."});return;}
  // Persist running BEFORE remote changes. Netlify retries must never repeat a lost-response logout.
  job.status="running";await put("jobs",id,job);
  try{
   const planId=job.planId||(await preview(job.queueId,undefined,scheduledOptions)).id;
   if(job.scheduleId&&Date.now()-Date.parse(job.scheduledAt)>90000)throw new Error("Scheduled dispatch window elapsed before execution.");
   job.runId=planId;await put("jobs",id,job);
   const run=await execute(planId,job.actor||`schedule:${job.scheduleId}`);
   job.status=run.status==="complete"?"complete":"failed";job.detail=run.status;
  }catch(e){job.status="failed";job.detail=e instanceof Error?e.message:"Agent action failed";}
  await put("jobs",id,job);await audit("scheduler.finished",`${id}: ${job.status}`);
  if(job.scheduleId){const {notifyRunResult}=await import("./notifications");await notifyRunResult(`Automation ${job.status==="complete"?"succeeded":"failed"}`,`Schedule ${job.scheduleId} on queue ${job.queueId}: ${job.status}${job.detail?` (${job.detail})`:""}.`).catch(()=>{});}
 }finally{await release(`job:${id}`,owner);}
}
