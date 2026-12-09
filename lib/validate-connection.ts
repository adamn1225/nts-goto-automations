import {parse} from "lossless-json";
export async function validateConnection(access:string){
 async function read(url:string){const r=await fetch(url,{headers:{Authorization:`Bearer ${access}`},signal:AbortSignal.timeout(10000),redirect:"error",cache:"no-store"});if(!r.ok)throw new Error(`GoTo connection validation failed (${r.status}); the existing connection was preserved.`);return parse(await r.text()) as Record<string,unknown>;}
 const me=await read("https://api.getgo.com/admin/rest/v1/me");
 const account=process.env.GOTO_ACCOUNT_KEY||String(me.accountKey||"");
 if(!/^\d+$/.test(account))throw new Error("GoTo did not identify a numeric account. Existing connection preserved.");
 await read(`https://api.goto.com/voice-admin/v1/call-queues?accountKey=${encodeURIComponent(account)}&pageSize=1`);
 return {userKey:String(me.key||""),email:typeof me.email==="string"?me.email:undefined,account,validatedAt:new Date().toISOString()};
}
