import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {canonicalEmail,emailAliases,uniqueMailboxes} from "../lib/email-identity";
import {sendEmail,emailBody} from "../lib/mail";
import {inviteOperator,beginPasswordSetup,completePasswordSetup,readSetupCookie} from "../lib/invitations";
import {findAuthUser,operatorForToken,supabaseSignIn} from "../lib/supabase";
import {encrypt} from "../lib/security";
type MailBody={personalizations:{to:{email:string}[]}[];tracking_settings:{click_tracking:{enable:boolean};open_tracking:{enable:boolean}};content:{type:string;value:string}[]};
process.env.STORAGE_BACKEND="sqlite";delete process.env.NETLIFY;delete process.env.SITE_ID;
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"nts-email-tests-"));process.env.GOTO_MODE="demo";
process.env.SUPABASE_URL="https://example.supabase.co";process.env.SUPABASE_PUBLISHABLE_KEY="test";process.env.SUPABASE_SECRET_KEY="sb_secret_test";
process.env.SENDGRID_API_KEY="test";process.env.SENDGRID_FROM_EMAIL="notifications@ntslogistics.com";process.env.TOKEN_ENCRYPTION_KEY="a".repeat(64);
process.env.APP_URL="http://localhost:3000";
test("only the approved NTS domains are aliases; plus tags and other domains remain distinct",()=>{
 assert.equal(canonicalEmail("  Noah@NationwideTransportServices.com "),"noah@ntslogistics.com");
 assert.deepEqual(emailAliases("noah@ntslogistics.com"),["noah@ntslogistics.com","noah@nationwidetransportservices.com"]);
 assert.equal(canonicalEmail("noah+test@ntslogistics.com"),"noah+test@ntslogistics.com");
 assert.deepEqual(emailAliases("noah@example.com"),["noah@example.com"]);
 assert.equal(uniqueMailboxes(["noah@ntslogistics.com","noah@nationwidetransportservices.com"]).length,1);
});
test("both login domains use the original Auth account email and UUID",async()=>{
 const old=fetch;let supplied="";globalThis.fetch=async(input,init)=>{const url=String(input);if(url.includes("/admin/users"))return Response.json({users:[{id:"original",email:"noah@nationwidetransportservices.com"}]});if(url.includes("/token?")){supplied=JSON.parse(String(init?.body)).email;return Response.json({access_token:"a",expires_in:3600});}if(url.includes("/auth/v1/user"))return Response.json({id:"original"});return Response.json([{user_id:"original",role:"administrator",enabled:true}]);};
 try{const session=await supabaseSignIn("noah@ntslogistics.com","private-password");assert.equal(supplied,"noah@nationwidetransportservices.com");assert.equal(session.operator.id,"original");}finally{globalThis.fetch=old;}
});
test("separate existing accounts for both aliases are rejected without trying either password",async()=>{
 const old=fetch;let calls=0;globalThis.fetch=async()=>{calls++;return Response.json({users:[{id:"one",email:"noah@ntslogistics.com"},{id:"two",email:"noah@nationwidetransportservices.com"}]});};
 try{await assert.rejects(()=>findAuthUser("noah@ntslogistics.com"),/separate accounts/);assert.equal(calls,1);}finally{globalThis.fetch=old;}
});
test("SendGrid batches recipients privately, deduplicates mailbox aliases and disables tracking",async()=>{
 const old=fetch;let body={} as MailBody;globalThis.fetch=async(_,init)=>{body=JSON.parse(String(init?.body));return new Response(null,{status:202,headers:{"x-message-id":"mail-id"}});};
 try{const result=await sendEmail({to:["a@ntslogistics.com","a@nationwidetransportservices.com","b@ntslogistics.com"],subject:"Summary",text:"Two queues"});assert.equal(result.status,"accepted");assert.equal(body.personalizations.length,2);assert.ok(body.personalizations.every(p=>p.to.length===1));assert.equal(body.tracking_settings.click_tracking.enable,false);assert.equal(body.tracking_settings.open_tracking.enable,false);assert.ok(!JSON.stringify(result).includes("test"));assert.ok(emailBody("<script>","<b>text</b>").includes("&lt;script&gt;"));}finally{globalThis.fetch=old;}
});
test("inviting grants access before sending a fragment link and never supplies an admin-chosen password",async()=>{
 const old=fetch;const order:string[]=[],sent:MailBody[]=[];let generated={email:"",type:""};
 globalThis.fetch=async(input,init)=>{const url=String(input);if(url.includes("/admin/users?"))return Response.json({users:[]});if(url.includes("/generate_link")){order.push("generate");generated=JSON.parse(String(init?.body));return Response.json({id:"new-user",hashed_token:"h".repeat(64),verification_type:"invite"});}if(url.includes("/app_operators")){order.push("access");return Response.json([]);}if(url.includes("sendgrid")){order.push("mail");sent.push(JSON.parse(String(init?.body)));return new Response(null,{status:202});}throw Error("Unexpected request");};
 try{const result=await inviteOperator("new@nationwidetransportservices.com","New User","viewer");assert.deepEqual(order,["generate","access","mail"]);assert.equal(generated.email,"new@ntslogistics.com");assert.equal(generated.type,"invite");assert.ok(!("password"in generated));assert.equal(result.mail.status,"accepted");assert.ok(sent[0].content[0].value.includes("/set-password#token_hash="));assert.ok(!JSON.stringify(result).includes("hhhh"));}finally{globalThis.fetch=old;}
});
test("failed operator grant rolls back the newly invited Auth user before any mail",async()=>{
 const old=fetch;let deleted=false,sent=false;globalThis.fetch=async(input,init)=>{const url=String(input);if(url.includes("/admin/users?"))return Response.json({users:[]});if(url.includes("/generate_link"))return Response.json({id:"rollback",hashed_token:"h".repeat(64),verification_type:"invite"});if(url.includes("/app_operators"))return new Response(null,{status:500});if(init?.method==="DELETE"){deleted=true;return new Response(null,{status:204});}sent=true;return new Response(null,{status:202});};
 try{await assert.rejects(()=>inviteOperator("rollback@ntslogistics.com","Rollback","viewer"),/invitation was not sent/);assert.equal(deleted,true);assert.equal(sent,false);}finally{globalThis.fetch=old;}
});
test("a failed email keeps a pending account available for resend and reports rejection",async()=>{
 const old=fetch;let deleted=false;globalThis.fetch=async(input,init)=>{const url=String(input);if(url.includes("/admin/users?"))return Response.json({users:[]});if(url.includes("/generate_link"))return Response.json({id:"pending",hashed_token:"h".repeat(64),verification_type:"invite"});if(url.includes("/app_operators"))return Response.json([]);if(init?.method==="DELETE")deleted=true;return new Response(null,{status:403});};
 try{const result=await inviteOperator("pending@ntslogistics.com","Pending","viewer");assert.equal(result.mail.status,"failed");assert.equal(deleted,false);}finally{globalThis.fetch=old;}
});
test("pending invitations cannot sign in until password setup completes; disabled users cannot redeem",async()=>{
 const old=fetch;let accepted=false,enabled=true;
 globalThis.fetch=async(input,init)=>{const url=String(input);if(url.includes("/verify"))return Response.json({access_token:"setup-access",expires_in:3600});if(url.includes("/auth/v1/user"))return Response.json({id:"invited"});if(init?.method==="PATCH"){accepted=true;return Response.json([]);}return Response.json(enabled?[{user_id:"invited",role:"viewer",enabled:true,invited_at:"today",password_set_at:accepted?"today":null}]:[]);};
 try{assert.equal(await operatorForToken("setup-access"),undefined);const setup=await beginPasswordSetup("h".repeat(64),"invite");assert.equal(readSetupCookie(encrypt(setup)).userId,"invited");await completePasswordSetup(setup,"user-chooses-a-long-password");assert.equal((await operatorForToken("setup-access"))?.id,"invited");enabled=false;await assert.rejects(()=>beginPasswordSetup("h".repeat(64),"invite"),/not an enabled/);assert.throws(()=>readSetupCookie(encrypt({...setup,expires:1})),/expired/);await assert.rejects(()=>beginPasswordSetup("h".repeat(64),"magiclink"),/Invalid/);}finally{globalThis.fetch=old;}
});
