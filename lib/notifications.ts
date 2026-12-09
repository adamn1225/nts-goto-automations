import {actionFingerprint,queueAction,queueActionLabels} from "./queue-actions";
import {audit} from "./db";
import {config} from "./config";
import {listOperators,type Operator} from "./supabase";
import {emailBody,sendEmail,type MailResult} from "./mail";
import type {Queue,Schedule} from "./types";
export function scheduleSummary(s:Schedule,queues:Queue[]){
 const days=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
 return `${s.label}\nAction: ${queueActionLabels[queueAction(s)]}\nTarget agents: ${(s.userKeys||[]).join(", ")||"Current roster"}\nExcluded agents: ${(s.excludedUserKeys||[]).join(", ")||"None"}\nDate: ${s.date||"Weekly recurrence"}\nStatus: ${s.enabled?"Enabled":"Disabled"}\nTime: ${s.time} America/New_York\nDays: ${[...s.days].sort().map(d=>days[d]).join(", ")}\nQueues: ${s.queueIds.map(id=>{const q=queues.find(q=>q.id===id);return q?`${q.name} (ext ${q.extensionNumber})`:id;}).join(", ")||"None"}`;
}
export function sameSchedule(a:Schedule|undefined,b:Schedule){return !!a&&actionFingerprint(a)===actionFingerprint(b)&&a.date===b.date&&a.label===b.label&&a.enabled===b.enabled&&a.time===b.time&&[...a.days].sort().join() === [...b.days].sort().join()&&[...a.queueIds].sort().join() === [...b.queueIds].sort().join();}
export async function notifyAdministrators(title:string,detail:string,actor:Operator):Promise<MailResult|undefined>{
 try{
  const c=await config();if(c.mode!=="live")return;
  const to=(await listOperators()).filter(o=>o.enabled&&o.role==="administrator").map(o=>o.email).filter(Boolean);
  const time=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",dateStyle:"full",timeStyle:"long"}).format(new Date());
  const text=`${detail}\n\nChanged by: ${actor.label}\nTime: ${time}\n\nOpen Queue Operations: ${c.origin}\n\nQueue access controls what this application may change. It does not change GoTo's incoming-call routing or ring strategy. Schedule changes do not run a reset immediately.`;
  const result=await sendEmail({to,subject:`NTS Queue Operations: ${title}`,text,html:emailBody(title,text)});
  await audit(`email.${result.status}`,`${title}; ${result.detail||(result.status==="accepted"?"SendGrid request accepted; delivery is tracked by SendGrid.":result.status.replaceAll("_"," "))}${result.messageId?`; message ${result.messageId}`:""}`);
  return result;
 }catch{await audit("email.failed",`${title}; operation saved, but notification could not be prepared.`).catch(()=>{});return {status:"failed",detail:"The change was saved, but the notification could not be prepared."};}
}
export function notificationNotice(result:MailResult|undefined){return !result?"":result.status==="accepted"?" Summary email accepted by SendGrid.":` Change saved; email ${result.status.replaceAll("_"," ")}. Check Activity and SendGrid before resending.`;}
