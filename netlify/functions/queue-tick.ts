import {schedulerTick} from "../../lib/cloud-scheduler";
const handler=async ()=>{if(process.env.DEPLOYMENT_CONTEXT!=="production")return;await schedulerTick();};
export default handler;
export const config={schedule:"* * * * *"};
