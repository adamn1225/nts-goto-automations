import {config as load} from "dotenv";
import {randomUUID} from "node:crypto";
import assert from "node:assert/strict";
load({path:".env.production",override:true,quiet:true});
async function main(){const {cloud}=await import("../lib/cloud-store");const id=`verification:${randomUUID()}`;
 const owners=await Promise.all(["one","two"].map(owner=>cloud<boolean>("rpc/ops_claim_lease",{method:"POST",body:JSON.stringify({p_id:id,p_owner:owner,p_ttl:30000})})));
 assert.equal(owners.filter(Boolean).length,1);const winner=owners[0]?"one":"two";
 await cloud("rpc/ops_release_lease",{method:"POST",body:JSON.stringify({p_id:id,p_owner:"wrong"})});assert.equal(await cloud("rpc/ops_claim_lease",{method:"POST",body:JSON.stringify({p_id:id,p_owner:"three",p_ttl:30000})}),false);
 await cloud("rpc/ops_release_lease",{method:"POST",body:JSON.stringify({p_id:id,p_owner:winner})});
 const claim={p_id:id,p_bucket:id,p_job_id:id,p_value:{status:"pending",test:true}};
 const enqueued=await Promise.all([1,2].map(()=>cloud<boolean>("rpc/ops_enqueue",{method:"POST",body:JSON.stringify(claim)})));assert.equal(enqueued.filter(Boolean).length,1);
 assert.equal((await cloud<unknown[]>(`ops_records?bucket=eq.${id}&select=id`)).length,1);
 const publicKey=process.env.SUPABASE_PUBLISHABLE_KEY!;
 const denied=await fetch(`${process.env.SUPABASE_URL}/rest/v1/ops_records?bucket=eq.${id}`,{headers:{apikey:publicKey}});assert.ok([401,403].includes(denied.status));
 const rpcDenied=await fetch(`${process.env.SUPABASE_URL}/rest/v1/rpc/ops_claim_occurrence`,{method:"POST",headers:{apikey:publicKey,"Content-Type":"application/json"},body:JSON.stringify({p_id:`${id}:forbidden`})});assert.ok([401,403,404].includes(rpcDenied.status));
 await cloud(`ops_records?bucket=eq.${id}`,{method:"DELETE"});await cloud(`ops_occurrences?id=eq.${id}`,{method:"DELETE"});
 console.log("Hosted verification passed: concurrent lease, owner-only release, atomic job deduplication, and public access denial. Test rows removed; no GoTo requests issued.");}
main().catch(()=>{console.error("Hosted storage verification failed; inspect operational storage configuration.");process.exit(1);});
