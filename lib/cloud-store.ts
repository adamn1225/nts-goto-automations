export function netlifyRuntime(){return !!(process.env.SITE_ID||process.env.NETLIFY);}
export function cloudEnabled(){if(netlifyRuntime()&&process.env.STORAGE_BACKEND!=="supabase")throw new Error("Netlify requires STORAGE_BACKEND=supabase.");if(netlifyRuntime()&&(process.env.DEPLOYMENT_CONTEXT||process.env.CONTEXT)!=="production"&&process.env.GOTO_MODE==="live")throw new Error("Live operations are disabled in deploy previews. Use a separate demo environment.");return process.env.STORAGE_BACKEND==="supabase";}
export async function cloud<T>(path:string,init:RequestInit={}):Promise<T>{
 const url=process.env.SUPABASE_URL,key=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key)throw new Error("Supabase operational storage is not configured.");
 const response=await fetch(`${url.replace(/\/$/,"")}/rest/v1/${path}`,{...init,headers:{apikey:key,...(!key.startsWith("sb_secret_")?{Authorization:`Bearer ${key}`}:{ }),"Content-Type":"application/json",Prefer:"return=representation",...init.headers},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw new Error(`Operational database request failed (${response.status}).`);
 const text=await response.text();return text?JSON.parse(text):undefined as T;
}
