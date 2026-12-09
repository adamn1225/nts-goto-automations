import {lease,release} from "./db";
export async function settingsChange<T>(change:()=>Promise<T>){
 const owner=await lease("settings-change",120000);
 if(!owner)throw new Error("Another queue or schedule change is being saved. Refresh before trying again.");
 try{return await change();}finally{await release("settings-change",owner);}
}
