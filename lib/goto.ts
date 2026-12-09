import { config } from "./config";
import { decrypt, encrypt } from "./security";
import { get, put, lease, release } from "./db";
import type { Member, Queue } from "./types";
import { parse } from "lossless-json";
type Tokens = {
    access: string;
    refresh?: string;
    expires: number;
    scope: string;
};
export async function exchange(fields: URLSearchParams) {
    const id = process.env.GOTO_CLIENT_ID, secret = process.env.GOTO_CLIENT_SECRET;
    if (!id || !secret)
        throw new Error("GoTo OAuth client is not configured.");
    const response = await fetch("https://authentication.logmeininc.com/oauth/token", {
        method: "POST", headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: fields, signal: AbortSignal.timeout(15000), cache: "no-store", redirect: "error",
    });
    if (!response.ok)
        throw new Error(`GoTo authorization failed (${response.status}). Reconnect if authorization expired.`);
    const data = await response.json();
    if (typeof data.access_token !== "string" || !Number.isFinite(data.expires_in) || data.expires_in <= 0)
        throw new Error("Invalid GoTo token response.");
    return data as {
        access_token: string;
        refresh_token?: string;
        expires_in: number;
        scope?: string;
    };
}
export async function saveTokens(data: Awaited<ReturnType<typeof exchange>>, previous?: Tokens) {
    const tokens: Tokens = { access: data.access_token, refresh: data.refresh_token || previous?.refresh, expires: Date.now() + data.expires_in * 1000, scope: data.scope ?? previous?.scope ?? "" };
    (await put("oauth", "tokens", encrypt(tokens)));
}
export async function connectionInfo() {
    const stored = (await get<string>("oauth", "tokens"));
    if (!stored)
        return { connected: false, scopes: [] as string[] };
    const token = decrypt<Tokens>(stored);
    return { connected: true, scopes: token.scope.split(/\s+/).filter(Boolean) };
}
async function accessToken() {
    for (let i = 0; i < 85; i++) {
        const stored = (await get<string>("oauth", "tokens"));
        if (!stored)
            throw new Error("Connect an authorized GoTo administrator first.");
        const token = decrypt<Tokens>(stored);
        if (token.expires > Date.now() + 60000)
            return token.access;
        const owner = (await lease("token-refresh", 60000));
        if (!owner) {
            await new Promise(r => setTimeout(r, 200));
            continue;
        }
        try {
            // The lease is shared by the web process and the schedule worker.
            const current = decrypt<Tokens>((await get<string>("oauth", "tokens"))!);
            if (current.expires > Date.now() + 60000)
                return current.access;
            if (!current.refresh)
                throw new Error("GoTo connection expired. Reconnect the administrator.");
            const data = await exchange(new URLSearchParams({ grant_type: "refresh_token", refresh_token: current.refresh }));
            (await saveTokens(data, current));
            return data.access_token;
        }
        finally {
            (await release("token-refresh", owner));
        }
    }
    throw new Error("Another process is refreshing GoTo authorization. Try again.");
}
export async function gotoRequest<T>(path: string, init: RequestInit = {}, service: "connect" | "admin" = "connect"): Promise<T> {
    const method = init.method || "GET";
    if (service === "admin" && method !== "GET")
        throw new Error("The account directory is read-only.");
    for (let attempt = 0; attempt < 3; attempt++) {
        const response = await fetch(`${service === "admin" ? "https://api.getgo.com/admin/rest/v1" : "https://api.goto.com"}${path}`, { ...init, method,
            headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000) });
        if (response.status === 429 && method === "GET" && attempt < 2) {
            const seconds = Number(response.headers.get("retry-after") || "1");
            if (!Number.isFinite(seconds) || seconds > 5)
                throw new Error("GoTo rate limit reached. Wait before trying again.");
            await new Promise(r => setTimeout(r, Math.max(1, seconds) * 1000));
            continue;
        }
        if (!response.ok) {
            const error = await response.json().catch(() => ({}));
            // Do not emit provider messages, which can contain account/contact data.
            throw new Error(`GoTo ${response.status}${typeof error.errorCode === "string" ? ` ${error.errorCode.replace(/[^A-Z0-9_]/g, "").slice(0, 80)}` : ""}${typeof error.reference === "string" ? ` (reference ${error.reference.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 100)})` : ""}`);
        }
        if (response.status === 204)
            return undefined as T;
        // Admin user keys are JSON int64 values. Ordinary JSON.parse rounds them.
        return service === "admin" ? parse(await response.text()) as T : response.json();
    }
    throw new Error("GoTo request failed.");
}
export async function collection<T>(path: string) {
    const items: T[] = [], seen = new Set<string>();
    let marker: string | undefined;
    do {
        const url = new URL(path, "https://api.goto.com");
        if (marker)
            url.searchParams.set("pageMarker", marker);
        const page = await gotoRequest<{
            items: T[];
            nextPageMarker?: string;
        }>(url.pathname + url.search);
        if (!Array.isArray(page.items))
            throw new Error("Unexpected GoTo collection response; refusing to use an incomplete roster.");
        items.push(...page.items);
        marker = page.nextPageMarker || undefined;
        if (marker && seen.has(marker))
            throw new Error("Repeated GoTo page marker; roster may be incomplete.");
        if (marker)
            seen.add(marker);
        if (seen.size > 1000)
            throw new Error("GoTo pagination limit exceeded.");
    } while (marker);
    return items;
}
const demoQueue: Queue = { id: "demo-test-180", name: "GoTo TEST QUEUE", extensionNumber: "180", type: "BASIC" };
export const demoMembers: Member[] = [{ userKey: "demo-andrew", name: "Andrew Adams" }, { userKey: "demo-julian", name: "Julian" }];
export interface QueueProvider {
    queues(): Promise<Queue[]>;
    members(queueId: string): Promise<Member[]>;
    membership(queueId: string, userKey: string, login: boolean): Promise<void>;
}
export async function provider(): Promise<QueueProvider> {
    if ((await config()).mode === "demo")
        return {
            queues: async () => [demoQueue],
            members: async (id) => { if (id !== demoQueue.id)
                throw new Error("Unknown demo queue."); return (await get<Member[]>("demo", "members")) ?? demoMembers; },
            membership: async (id, key, login) => {
                if (id !== demoQueue.id)
                    throw new Error("Unknown demo queue.");
                const members = (await get<Member[]>("demo", "members")) ?? demoMembers;
                (await put("demo", "members", login ? [...members.filter(m => m.userKey !== key), demoMembers.find(m => m.userKey === key) || { userKey: key }] : members.filter(m => m.userKey !== key)));
            },
        };
    return {
        queues: async () => { if (!(await config()).account)
            throw new Error("Connect GoTo and discover/select an account on the Connection tab."); return collection<Queue>(`/voice-admin/v1/call-queues?accountKey=${encodeURIComponent((await config()).account)}&pageSize=100`); },
        members: async (id) => {
            const items = await collection<Member>(`/voice-admin/v1/call-queues/${encodeURIComponent(id)}/users`);
            if (items.some(m => typeof m.userKey !== "string" || !m.userKey))
                throw new Error("Invalid userKey in GoTo roster.");
            return [...new Map(items.map(m => [m.userKey, m])).values()];
        },
        membership: async (id, key, login) => gotoRequest(`/voice-admin/v1/call-queues/${encodeURIComponent(id)}/users${login ? "" : `/${encodeURIComponent(key)}`}`, { method: login ? "POST" : "DELETE", ...(login ? { body: JSON.stringify({ userKey: key }) } : {}) }),
    };
}
