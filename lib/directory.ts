import { config } from "./config";
import { collection, gotoRequest, provider } from "./goto";
import type { Queue } from "./types";
export type DirectoryUser = {
    userKey: string;
    name: string;
    email?: string;
    status: string;
    roles: string[];
    admin: "yes" | "no" | "unknown";
    lines: {
        id: string;
        name: string;
        number: string;
        primary: boolean;
    }[];
    loggedInQueueIds: string[];
    source: "admin" | "connect" | "demo";
};
export type Directory = {
    users: DirectoryUser[];
    queues: Queue[];
    queueReads: {
        queueId: string;
        count?: number;
        error?: string;
    }[];
    warnings: string[];
    retrievedAt: string;
    mode: "demo" | "live";
    membershipComplete: boolean;
    accountUsersComplete: boolean;
};
type AdminUser = {
    key: unknown;
    firstName?: string;
    lastName?: string;
    email?: string;
    status?: string;
    adminRoles?: string[];
    roleSetRoles?: string[];
    billingRoles?: string[];
    sysRoleSets?: string[];
    parentAccountDelegatedAdmin?: boolean;
    settings?: {
        PARTNER?: {
            roleSetRoles?: string[];
        };
        partner?: {
            roleSetRoles?: string[];
        };
    };
};
type ConnectUser = {
    userKey: string;
    userId: string;
    lines: DirectoryUser["lines"];
};
export function normalizeAdmin(user: AdminUser): DirectoryUser {
    const userKey = String(user.key ?? "");
    if (!/^\d+$/.test(userKey))
        throw new Error("Invalid Admin API user key.");
    const roles = [...new Set([...(user.adminRoles || []), ...(user.roleSetRoles || []), ...(user.billingRoles || []), ...(user.settings?.PARTNER?.roleSetRoles || []), ...(user.settings?.partner?.roleSetRoles || [])].filter(r => r !== "NO_ACCESS"))];
    const known = Array.isArray(user.adminRoles) && Array.isArray(user.roleSetRoles) && !(user.sysRoleSets?.length);
    return { userKey, name: [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email || `User ${userKey}`, email: user.email, status: user.status || "UNKNOWN", roles, admin: roles.length || user.parentAccountDelegatedAdmin ? "yes" : known ? "no" : "unknown", lines: [], loggedInQueueIds: [], source: "admin" };
}
export async function adminUsers() {
    const account = (await config()).account;
    // Non-numeric account keys fall back to the caller's default account in this API.
    if (!/^\d+$/.test(account))
        throw new Error("A numeric account key is required for account-wide discovery.");
    const users: DirectoryUser[] = [], seen = new Set<string>();
    let offset = 0;
    for (let pageNumber = 0; pageNumber < 1000; pageNumber++) {
        const page = await gotoRequest<{
            results: AdminUser[];
            total: unknown;
        }>(`/accounts/${encodeURIComponent(account)}/users?offset=${offset}&pageSize=100`, {}, "admin");
        const total = Number(page.total);
        if (!Array.isArray(page.results) || !Number.isSafeInteger(total) || total < 0)
            throw new Error("Invalid Admin API directory pagination.");
        for (const row of page.results) {
            const user = normalizeAdmin(row);
            if (seen.has(user.userKey))
                throw new Error("Account directory changed during pagination. Refresh to retrieve a complete list.");
            seen.add(user.userKey);
            users.push(user);
        }
        offset += page.results.length;
        if (offset >= total)
            return users;
        if (!page.results.length)
            throw new Error("Admin API returned an incomplete directory page.");
    }
    throw new Error("Account directory pagination limit exceeded.");
}
export async function directory(): Promise<Directory> {
    const mode = (await config()).mode, p = (await provider()), queues = await p.queues();
    const warnings: string[] = [];
    let users: DirectoryUser[] = [];
    let accountUsersComplete = false;
    if (mode === "demo") {
        users = [{ userKey: "demo-andrew", name: "Andrew Adams", status: "ACTIVE", admin: "no", roles: [], lines: [{ id: "demo-line-a", name: "Andrew (sample)", number: "101", primary: true }], loggedInQueueIds: [], source: "demo" },
            { userKey: "demo-julian", name: "Julian", status: "ACTIVE", admin: "no", roles: [], lines: [{ id: "demo-line-j", name: "Julian (sample)", number: "102", primary: true }], loggedInQueueIds: [], source: "demo" },
            { userKey: "demo-unassigned", name: "Sample broker", status: "ACTIVE", admin: "no", roles: [], lines: [], loggedInQueueIds: [], source: "demo" },
            { userKey: "demo-admin", name: "Sample administrator", status: "ACTIVE", admin: "yes", roles: ["SUPER_USER"], lines: [], loggedInQueueIds: [], source: "demo" }];
        accountUsersComplete = true;
    }
    else {
        const [admin, connect] = await Promise.allSettled([adminUsers(), collection<ConnectUser>(`/users/v1/users?accountKey=${encodeURIComponent((await config()).account)}`)]);
        if (admin.status === "fulfilled") {
            users = admin.value;
            accountUsersComplete = true;
        }
        else
            warnings.push(`Account names and admin roles unavailable: ${admin.reason instanceof Error ? admin.reason.message : "Admin API failed"}. Requires identity: and account-wide administrative access.`);
        if (connect.status === "fulfilled") {
            const byKey = new Map(users.map(u => [u.userKey, u]));
            for (const row of connect.value) {
                if (typeof row.userKey !== "string" || !Array.isArray(row.lines))
                    throw new Error("Invalid GoTo Connect users response.");
                let user = byKey.get(row.userKey);
                if (!user) {
                    user = { userKey: row.userKey, name: row.lines.find(l => l.primary)?.name || `User ${row.userKey}`, status: "UNKNOWN", admin: "unknown", roles: [], lines: [], loggedInQueueIds: [], source: "connect" };
                    users.push(user);
                    byKey.set(row.userKey, user);
                }
                user.lines = row.lines;
            }
        }
        else
            warnings.push(`Extension mappings unavailable: ${connect.reason instanceof Error ? connect.reason.message : "Users API failed"}. Requires users.v1.lines.read and Configure PBX/super-admin access.`);
        if (admin.status === "rejected" && connect.status === "rejected")
            throw new Error("User discovery failed for both the account directory and GoTo Connect. Check the Connection tab, scopes, and administrator permissions.");
    }
    const queueReads: Directory["queueReads"] = [];
    let cursor = 0;
    await Promise.all(Array.from({ length: Math.min(4, queues.length) }, async () => {
        while (cursor < queues.length) {
            const q = queues[cursor++];
            try {
                const members = await p.members(q.id);
                queueReads.push({ queueId: q.id, count: members.length });
                for (const member of members) {
                    const user = users.find(u => u.userKey === member.userKey);
                    if (user)
                        user.loggedInQueueIds.push(q.id);
                    else
                        warnings.push(`Queue ${q.extensionNumber} returned user ${member.userKey}, absent from available directory data.`);
                }
            }
            catch (error) {
                queueReads.push({ queueId: q.id, error: error instanceof Error ? error.message : "Roster unavailable" });
            }
        }
    }));
    const membershipComplete = queueReads.every(r => !r.error);
    if (!membershipComplete)
        warnings.push("Some queue rosters could not be read. An empty login list for a user may be incomplete.");
    return { users: users.sort((a, b) => a.name.localeCompare(b.name)), queues, queueReads, warnings, retrievedAt: new Date().toISOString(), mode, membershipComplete, accountUsersComplete };
}
