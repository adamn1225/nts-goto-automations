import {createHash} from "node:crypto";
import {adminRequest,findAuthUser,operatorForToken,request,validatePassword,type AuthUser} from "./supabase";
import {canonicalEmail} from "./email-identity";
import {config} from "./config";
import {lease,release} from "./db";
import {assertMailConfigured,emailBody,sendEmail} from "./mail";
import {decrypt} from "./security";
type Link={hashed_token:string;verification_type:"invite"|"recovery";id:string};
type Setup={purpose:"password-setup";access:string;userId:string;expires:number;sessionExpires:number};
async function generate(email:string,type:"invite"|"recovery"):Promise<Link>{
 const r=await adminRequest("/auth/v1/admin/generate_link",{method:"POST",body:JSON.stringify({type,email})});
 if(!r.ok)throw new Error("Could not create a password setup link. Check Supabase account status.");
 const data=await r.json();
 if(typeof data.hashed_token!=="string"||typeof data.id!=="string"||!["invite","recovery"].includes(data.verification_type))throw new Error("Invalid password setup link response.");
 return data;
}
async function emailLink(email:string,name:string,link:Link,invitation:boolean){
 const origin=(await config()).origin;
 const url=`${origin}/set-password#${new URLSearchParams({token_hash:link.hashed_token,type:link.verification_type})}`;
 const title=invitation?"You're invited to NTS Queue Operations":"Set your NTS Queue Operations password";
 const text=`Hi ${name||"there"},\n\n${invitation?"You have been invited to NTS Queue Operations. Choose your own password to finish setting up your account.":"An application administrator requested a password link for your account. Choose your new password using the button below."}\n\nSign-in email: ${email}\nFor NTS staff, the same name at @ntslogistics.com or @nationwidetransportservices.com works at sign-in.\n\nThis link can be used once. If it has expired, ask an application administrator for a new link. If you were not expecting this email, contact your administrator.`;
 return sendEmail({to:[email],subject:title,text:`${text}\n\nChoose password: ${url}`,html:emailBody(title,text,{label:"Choose your password",url})});
}
export async function inviteOperator(email:string,name:string,role:string){
 assertMailConfigured();email=canonicalEmail(email);
 if(!["administrator","viewer"].includes(role))throw new Error("Choose a role.");
 if(!name.trim()||name.length>100)throw new Error("Enter a display name (up to 100 characters).");
 const key=`invite:${createHash("sha256").update(email).digest("hex")}`,owner=await lease(key,120000);
 if(!owner)throw new Error("An invitation for this mailbox is already being prepared.");
 try{
  if(await findAuthUser(email))throw new Error("An account for this mailbox already exists. Use Send password link on its existing row.");
  const link=await generate(email,"invite");
  const access=await adminRequest("/rest/v1/app_operators",{method:"POST",body:JSON.stringify({user_id:link.id,display_name:name.trim(),role,enabled:true,invited_at:new Date().toISOString()})});
  if(!access.ok){await adminRequest(`/auth/v1/admin/users/${link.id}`,{method:"DELETE"});throw new Error("Could not grant application access; the invitation was not sent.");}
  const mail=await emailLink(email,name.trim(),link,true);
  return {id:link.id,mail};
 }finally{await release(key,owner);}
}
export async function sendPasswordLink(userId:string){
 assertMailConfigured();
 const [profile,access]=await Promise.all([adminRequest(`/auth/v1/admin/users/${encodeURIComponent(userId)}`),adminRequest(`/rest/v1/app_operators?user_id=eq.${encodeURIComponent(userId)}&select=display_name,enabled,invited_at,password_set_at`)]);
 if(!profile.ok||!access.ok)throw new Error("Could not load the invited account.");
 const user=await profile.json() as AuthUser,rows=await access.json(),row=rows[0];
 if(!user.email||!row?.enabled)throw new Error("Enable the operator before sending a password link.");
 const resolved=await findAuthUser(user.email);if(resolved?.id!==userId)throw new Error("Email identity could not be resolved.");
 const link=await generate(user.email,user.email_confirmed_at?"recovery":"invite");
 if(link.id!==userId)throw new Error("Password link belongs to another account.");
 return emailLink(user.email,row.display_name,link,!!row.invited_at&&!row.password_set_at);
}
export async function beginPasswordSetup(hash:unknown,type:unknown):Promise<Setup>{
 if(typeof hash!=="string"||!/^[a-zA-Z0-9_-]{20,256}$/.test(hash)||!["invite","recovery"].includes(String(type)))throw new Error("Invalid or expired invitation link. Ask an administrator for a new link.");
 const response=await request("/auth/v1/verify",undefined,{method:"POST",body:JSON.stringify({token_hash:hash,type})});
 if(!response.ok)throw new Error("This password link has expired or was already used. Ask an administrator for a new link.");
 const data=await response.json();
 if(typeof data.access_token!=="string"||!Number.isFinite(data.expires_in)||data.expires_in<=0)throw new Error("Invalid password setup session.");
 const operator=await operatorForToken(data.access_token,true);if(!operator)throw new Error("This account is not an enabled application operator.");
 return {purpose:"password-setup",access:data.access_token,userId:operator.id,expires:Date.now()+Math.min(900,data.expires_in)*1000,sessionExpires:Date.now()+data.expires_in*1000};
}
export function readSetupCookie(cookie:string|undefined){
 if(!cookie)throw new Error("Password setup expired. Request a new link.");
 let setup:Setup;try{setup=decrypt<Setup>(cookie);}catch{throw new Error("Invalid password setup session.");}
 if(setup.purpose!=="password-setup"||!setup.userId||!setup.access||!Number.isFinite(setup.expires)||setup.expires<Date.now())throw new Error("Password setup expired. Request a new link.");
 return setup;
}
export async function completePasswordSetup(setup:Setup,password:unknown){
 validatePassword(password);const operator=await operatorForToken(setup.access,true);
 if(!operator||operator.id!==setup.userId)throw new Error("This account is not an enabled application operator.");
 const update=await request("/auth/v1/user",setup.access,{method:"PUT",body:JSON.stringify({password})});
 if(!update.ok)throw new Error("Supabase did not accept this password. Choose a different password and try again.");
 const saved=await adminRequest(`/rest/v1/app_operators?user_id=eq.${encodeURIComponent(setup.userId)}`,{method:"PATCH",body:JSON.stringify({password_set_at:new Date().toISOString()})});
 if(!saved.ok)throw new Error("Could not finish application setup. Try saving your password again.");
 return {access:setup.access,seconds:Math.max(1,Math.min(3600,Math.floor((setup.sessionExpires-Date.now())/1000))),operator};
}
