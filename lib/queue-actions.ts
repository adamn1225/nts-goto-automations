export type QueueAction="logout_all"|"logout_selected"|"login_selected";
export type QueueActionOptions={queueAction?:QueueAction;userKeys?:string[];excludedUserKeys?:string[]};
export const queueActionLabels:Record<QueueAction,string>={logout_all:"Log out all currently logged-in agents",logout_selected:"Log out selected agents",login_selected:"Log in selected agents"};
export function queueAction(value:QueueActionOptions){return value.queueAction||"logout_all";}
export function validateQueueActionOptions(value:QueueActionOptions):QueueActionOptions{
 const action=queueAction(value);if(!Object.hasOwn(queueActionLabels,action))throw new Error("Choose an explicit login or logout action.");
 const keys=(v:unknown)=>{if(v===undefined)return [];if(!Array.isArray(v)||v.length>500||v.some(k=>typeof k!=="string"||!k.trim()||k.length>100))throw new Error("Invalid agent selection.");return [...new Set(v as string[])];};
 const userKeys=keys(value.userKeys),excludedUserKeys=keys(value.excludedUserKeys);
 if(action!=="logout_all"&&!userKeys.length)throw new Error("Select at least one agent for this action.");
 if(action==="logout_all"&&userKeys.length||action!=="logout_all"&&excludedUserKeys.length)throw new Error("Agent selection does not match the chosen action.");
 return {queueAction:action,userKeys,excludedUserKeys};
}
export function actionConfirmation(value:QueueActionOptions,extension:string){return `${queueAction(value)==="login_selected"?"LOG IN":"LOG OUT"} ${extension}`;}
export function actionFingerprint(value:QueueActionOptions){return JSON.stringify({action:queueAction(value),users:[...(value.userKeys||[])].sort(),excluded:[...(value.excludedUserKeys||[])].sort()});}
