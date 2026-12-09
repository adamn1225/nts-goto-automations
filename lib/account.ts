import { readFileSync,mkdirSync,writeFileSync,renameSync } from "node:fs";
import { resolve,join } from "node:path";
import { randomUUID } from "node:crypto";
export type Accounts={clientId:string;accounts:{key:string;name:string}[];selected:string};
export function accountState():Accounts{
  try{const d=JSON.parse(readFileSync(resolve(/* turbopackIgnore: true */ process.env.DATA_DIR||"data","account.json"),"utf8"));if(d.clientId===(process.env.GOTO_CLIENT_ID||""))return d;}catch{}
  return {clientId:process.env.GOTO_CLIENT_ID||"",accounts:[],selected:""};
}
export function saveAccountState(d:Accounts){const dir=resolve(/* turbopackIgnore: true */process.env.DATA_DIR||"data");mkdirSync(dir,{recursive:true,mode:0o700});const tmp=join(dir,`account-${randomUUID()}.tmp`);writeFileSync(tmp,JSON.stringify(d),{mode:0o600});renameSync(tmp,join(dir,"account.json"));}
