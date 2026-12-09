import {get,put} from "./db";
export type Accounts={clientId:string;accounts:{key:string;name:string}[];selected:string};
export async function accountState():Promise<Accounts>{return await get<Accounts>("connection","accounts")||{clientId:process.env.GOTO_CLIENT_ID||"",accounts:[],selected:""};}
export async function saveAccountState(d:Accounts){await put("connection","accounts",d);}
