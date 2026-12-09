import type { Evidence } from "./types";
type Participant = {id:string; legId?:string; status?:{value:string}; type?:{value:string;lineId?:string;userKey?:string;name?:string;deviceId?:string}};
type State = {id:string;sequenceNumber:number;timestamp:string;type:string;participants:Participant[];interactiveVoiceResponseSystems?:{type?:{value:string;queueId?:string}}[]};
export type DetailedReport = {conversationSpaceId:string;accountKey:string;callEnded:string;direction:string;participants:Participant[];callStates:State[];truncated?:boolean; metadata?:{truncated?:boolean}};
export function analyze(input: unknown): Evidence[] {
  const r=input as DetailedReport;
  if(!r || typeof r.conversationSpaceId!=="string" || typeof r.accountKey!=="string" || !r.callEnded || !Number.isFinite(Date.parse(r.callEnded)) || !Array.isArray(r.callStates) || !Array.isArray(r.participants)) throw new Error("Expected a completed GoTo detailed report with callStates and participants.");
  if(r.direction!=="INBOUND") throw new Error("Only inbound conversations are supported by this review.");
  if(r.callStates.length>10_000) throw new Error("Report has too many states.");
  const dedup=new Map<number,State>(); let conflict=false;
  for(const s of r.callStates) {
    if(!s || !Number.isInteger(s.sequenceNumber) || s.sequenceNumber<0 || !Number.isFinite(Date.parse(s.timestamp)) || !Array.isArray(s.participants)) throw new Error("Invalid report state.");
    const previous=dedup.get(s.sequenceNumber);
    if(previous && JSON.stringify(previous)!==JSON.stringify(s)) conflict=true;
    dedup.set(s.sequenceNumber,s);
  }
  const states=[...dedup.values()].sort((a,b)=>a.sequenceNumber-b.sequenceNumber);
  const gaps=states.some((s,i)=>i>0 && s.sequenceNumber!==states[i-1].sequenceNumber+1);
  const reversed=states.some((s,i)=>i>0 && Date.parse(s.timestamp)<Date.parse(states[i-1].timestamp));
  const queues=[...new Set(states.flatMap(s=>(s.interactiveVoiceResponseSystems||[]).filter(i=>i.type?.value==="CALL_QUEUE").map(i=>i.type?.queueId).filter((q):q is string=>!!q)))];
  const summary=new Map(r.participants.map(p=>[p.id,p]));
  const tracks=new Map<string,{participant:Participant;ring?:string;connected?:string;seenConnected:boolean;ambiguous:boolean}>();
  for(const state of states) for(const p of state.participants) {
    const merged:Participant={...summary.get(p.id),...p,type:{value:"",...summary.get(p.id)?.type,...p.type}};
    if(!["LINE","AGENT"].includes(merged.type?.value || "") || !merged.type?.lineId) continue;
    const id=`${p.id}:${p.legId||""}`;
    const t: {participant:Participant;ring?:string;connected?:string;seenConnected:boolean;ambiguous:boolean}=tracks.get(id)||{participant:merged,seenConnected:false,ambiguous:false};
    if(p.status?.value==="RINGING") {
      if(t.seenConnected) t.ambiguous=true;
      else t.ring ||= state.timestamp;
    }
    if(p.status?.value==="CONNECTED" && !t.seenConnected) {t.connected=state.timestamp;t.seenConnected=true;}
    tracks.set(id,t);
  }
  return [...tracks.values()].map(t=>{
    const notes:string[]=[];
    if(gaps)notes.push("Missing sequence numbers");
    if(conflict)notes.push("Conflicting duplicate states");
    if(reversed)notes.push("Non-monotonic timestamps");
    if(r.truncated || r.metadata?.truncated)notes.push("Report marked truncated");
    if(states[0]?.type!=="STARTING" || states.at(-1)?.type!=="ENDING")notes.push("Missing start or end state");
    if(!t.ring)notes.push("No participant ringing observation");
    if(!t.connected)notes.push("No participant connected observation");
    if(t.ambiguous)notes.push("Participant rang again after connection");
    const delay=t.ring && t.connected ? Date.parse(t.connected)-Date.parse(t.ring) : undefined;
    if(delay!==undefined && delay<0)notes.push("Connection precedes ringing");
    if(!queues.length)notes.push("No queue context in this report");
    if(queues.length>1)notes.push("Multiple queues; agent attribution requires review");
    const type=t.participant.type!;
    return {conversationSpaceId:r.conversationSpaceId,participantId:t.participant.id,lineId:type.lineId!,userKey:type.userKey,name:type.name||type.lineId!,deviceId:type.deviceId,ringingAt:t.ring,connectedAt:t.connected,delayMs:delay!==undefined && delay>=0 ? delay : undefined,queueIds:queues,quality:notes.length ? "incomplete" : "complete",notes} satisfies Evidence;
  });
}
export function demoReport(): DetailedReport {
  const participant={id:"demo-agent",legId:"demo-leg",type:{value:"LINE",lineId:"demo-line",name:"Sample agent"}};
  return {conversationSpaceId:"demo-conversation",accountKey:"demo-account",callEnded:"2026-12-08T22:05:30.000Z",direction:"INBOUND",participants:[participant],callStates:[
    {id:"s1",sequenceNumber:1,timestamp:"2026-12-08T22:05:00.000Z",type:"STARTING",participants:[]},
    {id:"s2",sequenceNumber:2,timestamp:"2026-12-08T22:05:02.000Z",type:"ACTIVE",participants:[{...participant,status:{value:"RINGING"}}],interactiveVoiceResponseSystems:[{type:{value:"CALL_QUEUE",queueId:"demo-test-180"}}]},
    {id:"s3",sequenceNumber:3,timestamp:"2026-12-08T22:05:02.240Z",type:"ACTIVE",participants:[{...participant,status:{value:"CONNECTED"}}]},
    {id:"s4",sequenceNumber:4,timestamp:"2026-12-08T22:05:30.000Z",type:"ENDING",participants:[]},
  ]};
}
