import { config } from "@/lib/config";
import { body, cookie, equal, errorResponse, sign, encrypt,requestCookie } from "@/lib/security";
import { get, put, audit } from "@/lib/db";
import { authProvider,supabaseSignIn,supabaseSignOut } from "@/lib/supabase";
export async function GET(){return Response.json({provider:authProvider(),mode:config().mode},{headers:{"Cache-Control":"no-store"}});}
export async function POST(request:Request) {
  try {
    if(request.headers.get("origin")!==new URL(config().origin).origin)throw new Error("Same-origin request required.");
    const b=await body(request);
    if(b.action==="logout"){
      if(authProvider()==="supabase")await supabaseSignOut(requestCookie(request,"nts_supabase"));
      const headers=new Headers();headers.append("Set-Cookie",cookie("nts_session","",0));headers.append("Set-Cookie",cookie("nts_supabase","",0));
      return Response.json({ok:true},{headers});
    }
    const attempt=get<{count:number;until:number}>("auth","attempts");
    if(attempt && attempt.until>Date.now() && attempt.count>=10)throw new Error("Too many sign-in attempts. Try again in ten minutes.");
    put("auth","attempts",{count:attempt && attempt.until>Date.now() ? attempt.count+1 : 1,until:attempt && attempt.until>Date.now() ? attempt.until : Date.now()+600_000});
    if(authProvider()==="supabase"){
      if(typeof b.email!=="string" || typeof b.password!=="string")throw new Error("Email and password are required.");
      const session=await supabaseSignIn(b.email,b.password);
      put("auth","attempts",{count:0,until:0});audit("session.login",`Supabase operator ${session.operator.id} signed in.`);
      return Response.json({ok:true},{headers:{"Set-Cookie":cookie("nts_supabase",encrypt({access:session.access}),session.seconds)}});
    }
    if(!process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length<16)throw new Error("Set an ADMIN_PASSWORD of at least 16 characters on the server.");
    if(typeof b.password!=="string" || !equal(b.password,process.env.ADMIN_PASSWORD))throw new Error("Invalid administrator password.");
    put("auth","attempts",{count:0,until:0});audit("session.login","Administrator signed in.");
    return Response.json({ok:true},{headers:{"Set-Cookie":cookie("nts_session",sign(String(Date.now()+8*3600_000)),8*3600)}});
  }catch(error){return errorResponse(error);}
}
