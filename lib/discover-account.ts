import { gotoRequest } from "./goto";
import { accountState, saveAccountState } from "./account";
export async function discoverAccount() {
    const keys = new Map<string, string>();
    const add = (v: unknown, name?: string) => { if (typeof v === "number" && !Number.isSafeInteger(v))
        return; const k = String(v ?? ""); if (/^\d+$/.test(k))
        keys.set(k, name || `GoTo account ${k}`); };
    try {
        const me = await gotoRequest<{
            items?: {
                accountKey: string;
                name?: string;
            }[];
        }>("/users/v1/me");
        for (const a of me.items || [])
            add(a.accountKey, a.name);
    }
    catch { }
    if (!keys.size) {
        const me = await gotoRequest<{
            accountKey?: unknown;
            accounts?: {
                key: unknown;
                name?: string;
            }[];
        }>("/me", {}, "admin");
        for (const a of me.accounts || [])
            add(a.key, a.name);
        if (!keys.size)
            add(me.accountKey);
    }
    if (!keys.size)
        throw new Error("GoTo returned no numeric account keys. Reconnect with identity: and users.v1.read scopes.");
    const previous = (await accountState());
    const selected = keys.has(previous.selected) ? previous.selected : keys.size === 1 ? [...keys.keys()][0] : "";
    const state = { clientId: process.env.GOTO_CLIENT_ID || "", accounts: [...keys].map(([key, name]) => ({ key, name })), selected };
    (await saveAccountState(state));
    return state;
}
