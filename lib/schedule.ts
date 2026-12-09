import {validateQueueActionOptions,actionFingerprint} from "./queue-actions";
import type { Schedule } from "./types";
export function easternParts(date: Date) {
  const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23",weekday:"short"}).formatToParts(date).map(p=>[p.type,p.value]));
  return { date:`${p.year}-${p.month}-${p.day}`, time:`${p.hour}:${p.minute}`, day:["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].indexOf(p.weekday) };
}
export function due(schedule: Schedule, date: Date) { const p=easternParts(date); return schedule.enabled && (!schedule.date||schedule.date===p.date) && schedule.days.includes(p.day) && schedule.time===p.time; }
export function validateSchedule(value: unknown): Schedule {
  const s=value as Schedule;
  if(!s || typeof s.id!=="string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(s.id) || typeof s.label!=="string" || !s.label.trim() || s.label.length>80 || !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time) || typeof s.enabled!=="boolean" || !Array.isArray(s.days) || !s.days.length || s.days.some(d=>!Number.isInteger(d)||d<0||d>6) || !Array.isArray(s.queueIds) || s.queueIds.some(q=>typeof q!=="string" || !q || q.length>200)) throw new Error("Invalid schedule.");
  if (s.enabled && !s.queueIds.length) throw new Error("Select at least one queue before enabling a schedule.");
  if(s.date!==undefined&&(typeof s.date!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s.date)||!Number.isFinite(Date.parse(s.date))||new Date(s.date).toISOString().slice(0,10)!==s.date))throw new Error("Choose a valid one-time date.");
  return {...validateQueueActionOptions(s),date:s.date,id:s.id,label:s.label.trim(),time:s.time,enabled:s.enabled,days:s.date?[new Date(s.date+"T12:00:00Z").getUTCDay()]:[...new Set(s.days)],queueIds:[...new Set(s.queueIds)]};
}

export function scheduleFingerprint(s:Schedule){return JSON.stringify({action:actionFingerprint(s),time:s.time,days:[...s.days].sort(),date:s.date||null,queues:[...s.queueIds].sort(),enabled:s.enabled});}
export function schedulesConflict(a:Schedule,b:Schedule){if(!a.enabled||!b.enabled||a.id===b.id||a.time!==b.time||!a.queueIds.some(id=>b.queueIds.includes(id))||!a.days.some(d=>b.days.includes(d)))return false;if(a.date&&b.date&&a.date!==b.date)return false;if(a.date&&!b.days.includes(new Date(a.date+"T12:00:00Z").getUTCDay()))return false;if(b.date&&!a.days.includes(new Date(b.date+"T12:00:00Z").getUTCDay()))return false;return actionFingerprint(a)!==actionFingerprint(b);}
