import {canonicalEmail,emailAliases,normalizedEmail} from "./email-identity";
import { decrypt } from "./security";
export type Operator={id:string;label:string;role:"administrator"|"viewer"};
export function authProvider(){return process.env.AUTH_PROVIDER==="supabase" ? "supabase" as const : "local" as const;}
function settings(){
  const url=process.env.SUPABASE_URL, key=process.env.SUPABASE_PUBLISHABLE_KEY;
  if(!url||!key)throw new Error("Supabase URL and publishable key are not configured.");
  const parsed=new URL(url);
  if(parsed.protocol!=="https:" && !(parsed.protocol==="http:"&&["localhost","127.0.0.1"].includes(parsed.hostname)))throw new Error("Supabase requires an HTTPS URL (or a local development instance).");
  return {url:parsed.origin,key};
}
export async function request(path:string,access?:string,init:RequestInit={}){
  const c=settings();
  return fetch(c.url+path,{...init,headers:{apikey:c.key,...(access ? {Authorization:`Bearer ${access}`} : {}),"Content-Type":"application/json"},signal:AbortSignal.timeout(10_000),redirect:"error",cache:"no-store"});
}
export async function operatorForToken(access:string,allowPending=false):Promise<Operator|undefined>{
  const userResponse=await request("/auth/v1/user",access);
  if(!userResponse.ok)return;
  const user=await userResponse.json();if(typeof user.id!=="string")return;
  const query=new URLSearchParams({user_id:`eq.${user.id}`,enabled:"eq.true",select:"user_id,display_name,role,enabled,invited_at,password_set_at",limit:"1"});
  const response=await request(`/rest/v1/app_operators?${query}`,access);
  if(!response.ok)return;
  const rows=await response.json(),row=Array.isArray(rows) ? rows[0] : undefined;
  if(!row || row.user_id!==user.id || row.enabled!==true || !["administrator","viewer"].includes(row.role))return;
  if(!allowPending&&row.invited_at&&!row.password_set_at)return;
  return {id:user.id,label:row.display_name||user.email||user.id,role:row.role};
}
export async function supabaseOperator(encryptedCookie:string|undefined){
  if(!encryptedCookie)return;
  try{const {access}=decrypt<{access:string}>(encryptedCookie);return await operatorForToken(access);}catch{return undefined;}
}
export async function supabaseSignIn(email:string,password:string){
  const supplied=normalizedEmail(email);
  const match=emailAliases(supplied).length>1?await findAuthUser(supplied):undefined;
  email=match?.email||canonicalEmail(supplied);
  const response=await request("/auth/v1/token?grant_type=password",undefined,{method:"POST",body:JSON.stringify({email,password})});
  if(!response.ok)throw new Error("Sign-in failed. Check the account credentials and application access with your administrator.");
  const data=await response.json();
  if(typeof data.access_token!=="string" || !Number.isFinite(data.expires_in) || data.expires_in<=0)throw new Error("Invalid Supabase session response.");
  const operator=await operatorForToken(data.access_token);
  if(!operator)throw new Error("This account is not an enabled application operator. Ask your administrator to grant access.");
  return {access:data.access_token,seconds:Math.min(data.expires_in,3600),operator};
}
export async function supabaseSignOut(encryptedCookie:string|undefined){
  if(!encryptedCookie)return;
  try{const {access}=decrypt<{access:string}>(encryptedCookie);await request("/auth/v1/logout?scope=local",access,{method:"POST"});}catch{/* Local cookie is still cleared when the provider is unavailable. */}
}

// Server-only admin operations. The secret key never reaches the browser and is used only here.
function adminKey(){
  const key=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!key)throw new Error("Account management needs SUPABASE_SECRET_KEY set on the server.");
  return key;
}
export async function adminRequest(path:string,init:RequestInit={}){
  const c=settings(),key=adminKey();
  return fetch(c.url+path,{...init,headers:{apikey:key,...(key.startsWith("sb_secret_") ? {} : {Authorization:`Bearer ${key}`}),"Content-Type":"application/json",Prefer:"return=representation",...(init.headers||{})},signal:AbortSignal.timeout(10_000),redirect:"error",cache:"no-store"});
}
export type OperatorRecord={id:string;email:string;name:string;role:"administrator"|"viewer";enabled:boolean;invitationPending?:boolean;emailConflict?:boolean};
export function validatePassword(password:unknown){
  if(typeof password!=="string"||password.length<12||password.length>128)throw new Error("Password must be 12 to 128 characters.");
  return password;
}
async function failure(response:Response,fallback:string){
  const detail=await response.json().catch(()=>({}));
  const message=String(detail.msg||detail.message||detail.error_description||"");
  return new Error(/already|registered|exists/i.test(message) ? "An account with that email already exists." : fallback);
}
export type AuthUser={id:string;email?:string;email_confirmed_at?:string;invited_at?:string};
export async function authUsers():Promise<AuthUser[]>{
 const users:AuthUser[]=[];
 for(let page=1;page<=100;page++){
  const response=await adminRequest(`/auth/v1/admin/users?per_page=200&page=${page}`);
  if(!response.ok)throw new Error("Could not resolve application accounts.");
  const data=await response.json();if(!Array.isArray(data.users))throw new Error("Invalid account directory response.");
  users.push(...data.users);if(data.users.length<200)return users;
 }
 throw new Error("Account directory pagination limit reached.");
}
export async function findAuthUser(email:string){
 const aliases=emailAliases(email),matches=(await authUsers()).filter(u=>u.email&&aliases.includes(u.email.toLowerCase()));
 if(matches.length>1)throw new Error("Both email aliases have separate accounts. Ask the integration owner to resolve the duplicate accounts before signing in or inviting this user.");
 return matches[0];
}
export async function listOperators():Promise<OperatorRecord[]>{
 const [response,users]=await Promise.all([adminRequest("/rest/v1/app_operators?select=user_id,display_name,role,enabled,invited_at,password_set_at&order=created_at.asc"),authUsers()]);
 if(!response.ok)throw new Error("Could not load accounts from Supabase.");
 const emails=new Map(users.map(u=>[u.id,u.email||""]));
 const counts=new Map<string,number>();for(const u of users)if(u.email){const key=canonicalEmail(u.email);counts.set(key,(counts.get(key)||0)+1);}
 return (await response.json()).map((r:{user_id:string;display_name:string;role:"administrator"|"viewer";enabled:boolean;invited_at?:string;password_set_at?:string})=>({id:r.user_id,email:emails.get(r.user_id)||"",name:r.display_name,role:r.role,enabled:r.enabled,invitationPending:!!r.invited_at&&!r.password_set_at,emailConflict:!!emails.get(r.user_id)&&(counts.get(canonicalEmail(emails.get(r.user_id)!))||0)>1}));
}
export async function createOperator(email:string,password:string,name:string,role:string){
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)throw new Error("Enter a valid email address.");
  if(!["administrator","viewer"].includes(role))throw new Error("Choose a role.");
  if(!name||name.length>100)throw new Error("Enter a display name (up to 100 characters).");
  validatePassword(password);
  const created=await adminRequest("/auth/v1/admin/users",{method:"POST",body:JSON.stringify({email,password,email_confirm:true})});
  if(!created.ok)throw await failure(created,"Could not create the account.");
  const user=await created.json();
  const access=await adminRequest("/rest/v1/app_operators",{method:"POST",body:JSON.stringify({user_id:user.id,display_name:name,role,enabled:true})});
  if(!access.ok){await adminRequest(`/auth/v1/admin/users/${user.id}`,{method:"DELETE"});throw new Error("Could not grant application access; the account was not created.");}
  return user.id as string;
}
export async function updateOperator(userId:string,patch:{role?:string;enabled?:boolean;name?:string}){
  const body:Record<string,unknown>={};
  if(patch.role!==undefined){if(!["administrator","viewer"].includes(patch.role))throw new Error("Choose a role.");body.role=patch.role;}
  if(patch.enabled!==undefined)body.enabled=patch.enabled;
  if(patch.name!==undefined){if(!patch.name||patch.name.length>100)throw new Error("Enter a display name (up to 100 characters).");body.display_name=patch.name;}
  const r=await adminRequest(`/rest/v1/app_operators?user_id=eq.${encodeURIComponent(userId)}`,{method:"PATCH",body:JSON.stringify(body)});
  if(!r.ok)throw new Error("Could not update the account.");
}
export async function setOperatorPassword(userId:string,password:string){
  validatePassword(password);
  const r=await adminRequest(`/auth/v1/admin/users/${encodeURIComponent(userId)}`,{method:"PUT",body:JSON.stringify({password})});
  if(!r.ok)throw await failure(r,"Could not set the password.");
}
export async function changeOwnPassword(encryptedCookie:string|undefined,current:string,next:string){
  validatePassword(next);
  if(!encryptedCookie)throw new Error("AUTH_REQUIRED");
  const {access}=decrypt<{access:string}>(encryptedCookie);
  const me=await request("/auth/v1/user",access);
  if(!me.ok)throw new Error("AUTH_REQUIRED");
  const {email}=await me.json();
  const check=await request("/auth/v1/token?grant_type=password",undefined,{method:"POST",body:JSON.stringify({email,password:current})});
  if(!check.ok)throw new Error("Current password is incorrect.");
  const r=await request("/auth/v1/user",access,{method:"PUT",body:JSON.stringify({password:next})});
  if(!r.ok)throw await failure(r,"Could not change the password.");
}
