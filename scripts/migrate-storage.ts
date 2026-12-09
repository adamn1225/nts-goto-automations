import {config as loadEnv,parse} from "dotenv";
import {readFileSync,existsSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {DatabaseSync} from "node:sqlite";
import {createDecipheriv} from "node:crypto";
async function main(){
 const local={...(existsSync(".env")?parse(readFileSync(".env")):{}),...(existsSync(".env.local")?parse(readFileSync(".env.local")):{})};
 loadEnv({path:".env.production",override:true,quiet:true});process.env.STORAGE_BACKEND="supabase";
 const {cloud}=await import("../lib/cloud-store");const {encrypt}=await import("../lib/security");
 const project=new URL(process.env.SUPABASE_URL!).hostname.split(".")[0];
 if(readFileSync("supabase/.temp/project-ref","utf8").trim()!==project)throw Error("Linked Supabase project does not match production configuration.");
 const apply=process.argv.includes("--apply"),source=resolve(local.DATA_DIR||"data","queue-ops.sqlite");
 const database=new DatabaseSync(source,{readOnly:true});
 const records=database.prepare("SELECT bucket,id,value FROM records WHERE bucket LIKE 'live:%'").all() as {bucket:string;id:string;value:string}[];
 const rows=records.filter(r=>!r.bucket.endsWith(":plans")&&!(r.bucket.endsWith(":meta")&&r.id==="worker"));
 const statePath=resolve(local.DATA_DIR||"data","account.json");
 if(existsSync(statePath)){const state=JSON.parse(readFileSync(statePath,"utf8"));if(state.clientId===process.env.GOTO_CLIENT_ID)rows.push({bucket:`live:connection:${state.clientId}:connection`,id:"accounts",value:JSON.stringify(state)});}
 const history=database.prepare("SELECT * FROM audit WHERE mode='live'").all() as {id:number;mode:string;account:string;at:string;action:string;detail:string}[];
 for(const a of history)rows.push({bucket:`live:${a.account}:legacy-audit`,id:String(a.id),value:JSON.stringify({...a,id:-a.id})});
 let copied=0,skipped=0;
 for(const row of rows){let value=JSON.parse(row.value);
  if(row.bucket.endsWith(":oauth")){
   if(row.bucket!==`live:connection:${process.env.GOTO_CLIENT_ID}:oauth`){skipped++;continue;}
   const [iv,tag,data]=value.split(".").map((s:string)=>Buffer.from(s,"base64url"));
   const decipher=createDecipheriv("aes-256-gcm",Buffer.from(local.TOKEN_ENCRYPTION_KEY||"","hex"),iv);decipher.setAuthTag(tag);
   value=encrypt(JSON.parse(Buffer.concat([decipher.update(data),decipher.final()]).toString()));
  }
  if(row.bucket.endsWith(":schedules"))value={...value,enabled:false};
  const query=new URLSearchParams({bucket:`eq.${row.bucket}`,id:`eq.${row.id}`,select:"id"});
  if((await cloud<unknown[]>(`ops_records?${query}`)).length){skipped++;continue;}
  if(apply)await cloud("ops_records?on_conflict=bucket,id",{method:"POST",headers:{Prefer:"resolution=ignore-duplicates,return=minimal"},body:JSON.stringify({bucket:row.bucket,id:row.id,value})});copied++;
 }
 // The owner is an existing enabled app administrator, not a GoTo password.
 const ownerEmail=process.env.INTEGRATION_OWNER_EMAIL;if(ownerEmail){
  const key=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY!;
  let id:string|undefined;
  for(let page=1;page<=100;page++){const r=await fetch(`${process.env.SUPABASE_URL}/auth/v1/admin/users?page=${page}&per_page=200`,{headers:{apikey:key,...(!key.startsWith("sb_secret_")?{Authorization:`Bearer ${key}`}:{})},signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error("Could not resolve integration owner.");const d=await r.json();id=d.users.find((u:{email?:string})=>u.email?.toLowerCase()===ownerEmail.toLowerCase())?.id;if(id||d.users.length<200)break;}
  if(!id)throw Error("Integration owner account was not found.");
  const operators=await cloud<{enabled:boolean;role:string}[]>(`app_operators?user_id=eq.${id}&select=enabled,role`);if(!operators[0]?.enabled||operators[0].role!=="administrator")throw Error("Integration owner must be an enabled app administrator.");
  if(apply){const file=readFileSync(".env.production","utf8").replace(/^GOTO_INTEGRATION_OWNER_IDS=.*$/m,`GOTO_INTEGRATION_OWNER_IDS=${id}`);writeFileSync(".env.production",file,{mode:0o600});}
  console.log("Integration owner verified as an enabled application administrator.");
 }
 if(apply&&!process.env.SCHEDULER_SECRET)throw Error("Scheduler secret missing.");
 console.log(`${apply?"Migrated":"Dry run"}: ${copied} records; ${skipped} existing/unrelated records skipped. Imported schedules disabled. No GoTo writes issued.`);database.close();
}
main().catch(()=>{console.error("Storage migration failed. Verify project linkage, source encryption key, and owner configuration; no secret values are printed.");process.exit(1);});
