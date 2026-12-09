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
async function request(path:string,access?:string,init:RequestInit={}){
  const c=settings();
  return fetch(c.url+path,{...init,headers:{apikey:c.key,...(access ? {Authorization:`Bearer ${access}`} : {}),"Content-Type":"application/json"},signal:AbortSignal.timeout(10_000),redirect:"error",cache:"no-store"});
}
export async function operatorForToken(access:string):Promise<Operator|undefined>{
  const userResponse=await request("/auth/v1/user",access);
  if(!userResponse.ok)return;
  const user=await userResponse.json();if(typeof user.id!=="string")return;
  const query=new URLSearchParams({user_id:`eq.${user.id}`,enabled:"eq.true",select:"user_id,display_name,role,enabled",limit:"1"});
  const response=await request(`/rest/v1/app_operators?${query}`,access);
  if(!response.ok)return;
  const rows=await response.json(),row=Array.isArray(rows) ? rows[0] : undefined;
  if(!row || row.user_id!==user.id || row.enabled!==true || !["administrator","viewer"].includes(row.role))return;
  return {id:user.id,label:row.display_name||user.email||user.id,role:row.role};
}
export async function supabaseOperator(encryptedCookie:string|undefined){
  if(!encryptedCookie)return;
  try{const {access}=decrypt<{access:string}>(encryptedCookie);return await operatorForToken(access);}catch{return undefined;}
}
export async function supabaseSignIn(email:string,password:string){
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
