import { guard } from "./security";
export function integrationOwner(id:string){return (process.env.GOTO_INTEGRATION_OWNER_IDS||"").split(",").map(s=>s.trim()).filter(Boolean).includes(id);}
export function canManageOperator(actorId:string,targetId:string){return !integrationOwner(targetId)||integrationOwner(actorId);}
export async function requireIntegrationOwner(request:Request,mutation=false){const user=await guard(request,mutation);if(user.role!=="administrator"||!integrationOwner(user.id))throw new Error("Only the designated integration owner can change the shared GoTo connection.");return user;}
