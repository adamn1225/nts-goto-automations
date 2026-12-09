import {netlifyRuntime} from "./cloud-store";
import {normalizedEmail,uniqueMailboxes} from "./email-identity";
export type MailResult={status:"accepted"|"failed"|"uncertain"|"not_configured"|"no_recipients";detail?:string;messageId?:string};
export function mailConfigured(){return !!(process.env.SENDGRID_API_KEY&&process.env.SENDGRID_FROM_EMAIL);}
export function assertMailConfigured(){if(!mailConfigured())throw new Error("Configure SENDGRID_API_KEY and SENDGRID_FROM_EMAIL before sending invitations.");normalizedEmail(process.env.SENDGRID_FROM_EMAIL!);if(netlifyRuntime()&&process.env.DEPLOYMENT_CONTEXT!=="production")throw new Error("Email sending is disabled in deploy previews.");}
function escape(value:string){return value.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));}
export function emailBody(title:string,text:string,button?:{label:string;url:string}){
 return `<!doctype html><html><body style="background:#f3f6f7;font-family:Arial,sans-serif;color:#17313d;padding:24px"><main style="max-width:620px;margin:auto;background:white;border-radius:12px;padding:32px"><p style="color:#245a53;font-weight:bold">NTS · QUEUE OPERATIONS</p><h1 style="font-size:24px">${escape(title)}</h1><div style="white-space:pre-wrap;line-height:1.6">${escape(text)}</div>${button?`<p style="margin-top:28px"><a href="${escape(button.url)}" style="background:#245a53;color:white;padding:14px 22px;border-radius:6px;display:inline-block;text-decoration:none">${escape(button.label)}</a></p>`:""}<p style="font-size:12px;color:#647783;margin-top:28px">NTS Queue Operations</p></main></body></html>`;
}
export async function sendEmail(input:{to:string[];subject:string;text:string;html?:string},sandbox=false):Promise<MailResult>{
 if(!mailConfigured())return {status:"not_configured",detail:"Email service is not configured."};
 if(netlifyRuntime()&&process.env.DEPLOYMENT_CONTEXT!=="production")return {status:"failed",detail:"Email is disabled in deploy previews."};
 const recipients=uniqueMailboxes(input.to);if(!recipients.length)return {status:"no_recipients"};
 try{
  const response=await fetch("https://api.sendgrid.com/v3/mail/send",{method:"POST",headers:{Authorization:`Bearer ${process.env.SENDGRID_API_KEY}`,"Content-Type":"application/json"},body:JSON.stringify({personalizations:recipients.map(email=>({to:[{email}]})),from:{email:normalizedEmail(process.env.SENDGRID_FROM_EMAIL!),name:process.env.SENDGRID_FROM_NAME||"NTS Queue Operations"},subject:input.subject,content:[{type:"text/plain",value:input.text},...(input.html?[{type:"text/html",value:input.html}]:[])],tracking_settings:{click_tracking:{enable:false,enable_text:false},open_tracking:{enable:false}},...(sandbox?{mail_settings:{sandbox_mode:{enable:true}}}:{})}),signal:AbortSignal.timeout(10000),redirect:"error",cache:"no-store"});
  if(!response.ok)return {status:"failed",detail:`SendGrid rejected the request (HTTP ${response.status}).`};
  return {status:"accepted",messageId:response.headers.get("x-message-id")||undefined};
 }catch{return {status:"uncertain",detail:"Email delivery acknowledgement was not received. Check SendGrid activity before resending."};}
}
