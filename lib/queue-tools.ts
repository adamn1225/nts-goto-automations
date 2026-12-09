import {config} from "./config";
import {provider,collection,gotoRequest,connectionInfo} from "./goto";
import {adminUsers} from "./directory";
import {resolveMemberNames} from "./member-names";
import {history,historyWindow,requireHistoryScope} from "./history";
export const queueCapabilities=[
 {title:"Queue inventory and current roster",status:"Available",detail:"Read every available queue, its UUID, extension, BASIC/ICR type and currently logged-in agents."},
 {title:"Agent login and logout",status:"Available",detail:"Explicit login/logout for one or many selected agents; a one-time logout of the current roster; optional agent exclusions."},
 {title:"Scheduled agent actions",status:"Available",detail:"Choose a login/logout action, weekly days or one date, exact Eastern time, queues and selected/excluded agents. This is app automation."},
 {title:"Queue extension metadata",status:"Read only",detail:"Inspect the queue extension's name, number, language, region and visibility fields returned by GoTo. Generic extension PATCH supports direct phone lines only."},
 {title:"Queue metrics, caller history and agent states",status:"Available with scopes/license",detail:"Read historical 15-minute queue metrics, queue visits and agent state history. Contact Center permissions and entitlements apply."},
 {title:"Open/close queue or toggle incoming calls",status:"GoTo Admin",detail:"No published queue on/off endpoint is exposed. Logging out agents does not close a queue; GoTo's no-agent/fallback routing still applies."},
 {title:"Ring strategy, timeouts and routing",status:"GoTo Admin",detail:"Blast ring/round robin, queue limits, fallback destinations, announcements, hold music, recording, wrap-up and SLA configuration are not exposed as writable queue settings."},
 {title:"Create, rename, renumber or delete a queue",status:"GoTo Admin",detail:"No dedicated queue creation/update/deletion operation is published. Do not use direct-line extension creation or PATCH as a queue editor."},
 {title:"Pause an agent / change queue eligibility",status:"GoTo Admin",detail:"Published membership login/logout is separate from permanent assignments, skills, priorities and pause status. Historical PAUSED states are read-only observations."},
 {title:"Legacy real-time sessions",status:"Deprecated API",detail:"The documented /v2/session endpoints are deprecated and do not configure queues. No legacy session is created by these tools."},
];
export async function queueTools(params:URLSearchParams){
 const c=await config(),view=params.get("view")||"details";
 if(view==="users"){
  if(c.mode==="demo")return {users:[{userKey:"demo-andrew",name:"Andrew Adams (sample)"},{userKey:"demo-julian",name:"Julian (sample)"},{userKey:"demo-admin",name:"Sample administrator"}]};
  return {users:(await adminUsers()).map(({userKey,name,admin,status})=>({userKey,name,admin,status})).sort((a,b)=>a.name.localeCompare(b.name))};
 }
 const p=await provider(),queue=(await p.queues()).find(q=>q.id===params.get("queueId"));
 if(!queue)throw new Error("Select a queue in the connected account.");
 if(view==="details"){
  const roster=await resolveMemberNames(await p.members(queue.id));let extension:Record<string,unknown>|undefined,extensionError:string|undefined;
  if(c.mode==="live")try{
   const extensions=await collection<Record<string,unknown>>(`/voice-admin/v1/extensions?${new URLSearchParams({accountKey:c.account,type:"CALL_QUEUE",pageSize:"100"})}`);
   const match=extensions.find(e=>e.id===queue.id)||extensions.find(e=>e.type==="CALL_QUEUE"&&e.number===queue.extensionNumber);
   if(match&&typeof match.id==="string"){
    if(match.type!=="CALL_QUEUE"||(match.accountKey!==undefined&&match.accountKey!==c.account))throw new Error("Extension does not belong to this queue account.");
    extension=match;
    const detail=await gotoRequest<Record<string,unknown>>(`/voice-admin/v1/extensions/${encodeURIComponent(match.id)}`);
    if(detail.type!=="CALL_QUEUE"||detail.accountKey!==c.account)throw new Error("Extension does not belong to this queue account.");extension=detail;
   }else extensionError="No matching CALL_QUEUE extension was returned. Queue UUIDs and extension IDs are different resources.";
  }catch(e){extensionError=`${extension?"Showing listed metadata; detailed extension lookup unavailable":"Extension metadata unavailable"}: ${e instanceof Error?e.message:"GoTo read failed."}`;}
  return {queue,members:roster.members,nameWarning:roster.warning,extension,extensionError,capabilities:queueCapabilities,scopes:c.mode==="live"?(await connectionInfo()).scopes:[],mode:c.mode};
 }
 if(!["metrics","agents","visits"].includes(view))throw new Error("Unknown queue tool.");
 const window=historyWindow(params.get("start"),params.get("end"));
 if(c.mode!=="live")return {items:[],rows:[],notice:"Demo mode: no real analytics requested.",retrievedAt:new Date().toISOString()};
 if(view==="visits")return history(new URLSearchParams({...Object.fromEntries(params),source:"queues"}));
 const marker=params.get("marker");if(marker&&marker.length>4000)throw new Error("Invalid page marker.");
 const agentIds=(params.get("agentIds")||"").split(",").map(s=>s.trim()).filter(Boolean);if(agentIds.length>100||agentIds.some(id=>id.length>100))throw new Error("Too many or invalid agent IDs.");
 await requireHistoryScope(view==="agents"?"cc-analytics.v1.agent-status.read":"queue-caller.v1.read");
 const page=await gotoRequest<{items?:Record<string,unknown>[];queueMetricsPeriods?:Record<string,unknown>[];nextPageMarker?:string}>(`/contact-center-analytics/v1/accounts/${encodeURIComponent(c.account)}/${view==="agents"?"agent-statuses":"queue-metrics"}`,{method:"POST",body:JSON.stringify({...window,pageSize:100,...(view==="agents"?{queueIds:[queue.id],...(agentIds.length?{agentIds}: {})}:{}),...(marker?{pageMarker:marker}:{})})});
 // The live API returns queueMetricsPeriods; the published schema calls this items.
 const records=view==="metrics"?(page.items||page.queueMetricsPeriods):page.items;
 if(!Array.isArray(records))throw new Error("Unexpected analytics response.");
 if(view==="metrics"&&records.some(period=>!Array.isArray(period.queueMetricsItems)))throw new Error("Unexpected queue metrics period; refusing to report incomplete data as empty.");
 const items=view==="metrics"?records.map(period=>({...period,queueMetricsItems:Array.isArray(period.queueMetricsItems)?period.queueMetricsItems.filter(m=>m.queueId===queue.id):[]})).filter(period=>period.queueMetricsItems.length):records;
 if(view==="agents"&&items.some(i=>i.queueId!==queue.id))throw new Error("Agent history included a different queue.");
 return {items,nextPageMarker:page.nextPageMarker,retrievedAt:new Date().toISOString(),notice:view==="metrics"?"15-minute historical aggregates for this queue. Zero-activity periods may be absent; another page can exist even when this page has no matching rows. Recent calls can take up to seven hours to appear.":"Historical agent login/logout, available, paused and working states. These are observations, not controls. Recent or ongoing states may be delayed up to seven hours."};
}
