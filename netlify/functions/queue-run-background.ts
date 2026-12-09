import {equal} from "../../lib/security";
import {runScheduledJob} from "../../lib/cloud-scheduler";
const handler=async (request:Request)=>{
 const secret=process.env.SCHEDULER_SECRET;
 if(process.env.DEPLOYMENT_CONTEXT!=="production"||!secret||secret.length<32||!equal(request.headers.get("authorization")||"",`Bearer ${secret}`))return new Response(null,{status:403});
 const b=await request.json();if(typeof b.id!=="string"||!/^[a-f0-9-]{36}$/i.test(b.id))return new Response(null,{status:400});
 await runScheduledJob(b.id);
};
export default handler;
export const config={background:true};
