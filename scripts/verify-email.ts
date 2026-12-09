import {config as loadEnv} from "dotenv";
import {randomUUID,randomBytes} from "node:crypto";
import assert from "node:assert/strict";
loadEnv({path:".env.production",override:true,quiet:true});
async function main(){
 const {sendEmail}=await import("../lib/mail");const {adminRequest,findAuthUser,listOperators,operatorForToken,supabaseSignIn}=await import("../lib/supabase");
 const {inviteOperator,beginPasswordSetup,completePasswordSetup}=await import("../lib/invitations");
 const operators=await listOperators();const conflicts=operators.filter(o=>o.emailConflict).length;
 console.log(`Existing alias conflicts: ${conflicts}. Enabled administrator recipients: ${operators.filter(o=>o.enabled&&o.role==="administrator").length}.`);
 assert.equal(conflicts,0,"Resolve existing duplicate aliases before deployment.");
 const sandbox=await sendEmail({to:["noah@ntslogistics.com"],subject:"NTS email configuration validation",text:"Sandbox validation only; this message is not delivered."},true);
 assert.equal(sandbox.status,"accepted",sandbox.detail||"SendGrid sandbox validation failed.");
 const email=`codex-invite-check-${randomUUID()}@ntslogistics.com`,password=`Verify!${randomBytes(30).toString("base64url")}`;
 const original=globalThis.fetch;let hash:string|undefined,type:string|undefined,id:string|undefined;
 try{
  globalThis.fetch=async(input,init)=>{
   if(String(input)==="https://api.sendgrid.com/v3/mail/send"){
    const body=JSON.parse(String(init?.body));assert.equal(body.personalizations[0].to[0].email,email);
    const link=String(body.content[0].value).match(/Choose password: (\S+)/)?.[1];assert.ok(link);
    const params=new URLSearchParams(new URL(link).hash.slice(1));hash=params.get("token_hash")||undefined;type=params.get("type")||undefined;
    body.mail_settings={sandbox_mode:{enable:true}};return original(input,{...init,body:JSON.stringify(body)});
   }
   return original(input,init);
  };
  const invited=await inviteOperator(email,"Temporary deployment verification","viewer");id=invited.id;assert.equal(invited.mail.status,"accepted");assert.ok(hash);assert.ok(type);
  const setup=await beginPasswordSetup(hash,type);assert.equal(await operatorForToken(setup.access),undefined);
  await completePasswordSetup(setup,password);
  for(const address of [email,email.replace("@ntslogistics.com","@nationwidetransportservices.com")])assert.equal((await supabaseSignIn(address,password)).operator.id,id);
  await assert.rejects(()=>beginPasswordSetup(hash,type),/expired|already used/);
  console.log("Hosted invitation verification passed: SendGrid sandbox, native one-use link, user-chosen password, pending-access gate and both login domains. No email delivered; temporary account removed.");
 }finally{
  globalThis.fetch=original;id ||= (await findAuthUser(email))?.id;
  if(id){const removed=await adminRequest(`/auth/v1/admin/users/${id}`,{method:"DELETE"});if(!removed.ok)throw new Error("Temporary verification account cleanup failed.");}
 }
}
main().catch(e=>{console.error(e instanceof Error?e.message:"Email verification failed.");process.exit(1);});
