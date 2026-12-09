import type { Schedule } from "./types";
export function easternParts(date: Date) {
  const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23",weekday:"short"}).formatToParts(date).map(p=>[p.type,p.value]));
  return { date:`${p.year}-${p.month}-${p.day}`, time:`${p.hour}:${p.minute}`, day:["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].indexOf(p.weekday) };
}
export function due(schedule: Schedule, date: Date) { const p=easternParts(date); return schedule.enabled && schedule.days.includes(p.day) && schedule.time===p.time; }
export function validateSchedule(value: unknown): Schedule {
  const s=value as Schedule;
  if(!s || typeof s.id!=="string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(s.id) || typeof s.label!=="string" || !s.label.trim() || s.label.length>80 || !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time) || typeof s.enabled!=="boolean" || !Array.isArray(s.days) || !s.days.length || s.days.some(d=>!Number.isInteger(d)||d<0||d>6) || !Array.isArray(s.queueIds) || s.queueIds.some(q=>typeof q!=="string" || !q || q.length>200)) throw new Error("Invalid schedule.");
  if (s.enabled && !s.queueIds.length) throw new Error("Select at least one queue before enabling a schedule.");
  return {id:s.id,label:s.label.trim(),time:s.time,enabled:s.enabled,days:[...new Set(s.days)],queueIds:[...new Set(s.queueIds)]};
}
