import {config} from "./config";
import {adminUsers} from "./directory";
import {get,put} from "./db";
import type {Member} from "./types";
type NameCache={at:number;names:{userKey:string;name:string}[]};
export function namedMembers(members:Member[],names:NameCache["names"]){
 const byKey=new Map(names.map(u=>[u.userKey,u.name]));
 // Preserve the live membership snapshot and exact int64 keys. Names are display-only.
 return members.map(m=>({...m,name:byKey.get(m.userKey)||m.name}));
}
export async function resolveMemberNames(members:Member[]):Promise<{members:Member[];warning?:string}>{
 if(!members.length)return {members};
 if((await config()).mode==="demo")return {members:namedMembers(members,[{userKey:"demo-andrew",name:"Andrew Adams"},{userKey:"demo-julian",name:"Julian"},{userKey:"demo-admin",name:"Sample administrator"}])};
 try{
  let cached=await get<NameCache>("member-names","directory");
  const missing=cached&&members.some(m=>!m.name&&!cached!.names.some(u=>u.userKey===m.userKey));
  // Normal refreshes reuse names for five minutes. Previously unknown users can be resolved after one minute.
  if(!cached||Date.now()-cached.at>(missing?60000:300000)){
   const users=await adminUsers();
   cached={at:Date.now(),names:users.filter(u=>u.name&&u.name!==`User ${u.userKey}`).map(({userKey,name})=>({userKey,name}))};
   await put("member-names","directory",cached).catch(()=>{});
  }
  const enriched=namedMembers(members,cached.names),unresolved=enriched.filter(m=>!m.name).length;
  return {members:enriched,warning:unresolved?`Names unavailable for ${unresolved} logged-in user(s). Their GoTo user keys are shown; queue membership is current.`:undefined};
 }catch{
  return {members,warning:"User names could not be retrieved from the GoTo directory. User keys are shown; queue membership is still available. Check the shared GoTo connection's directory permissions."};
 }
}
