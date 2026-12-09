process.env.STORAGE_BACKEND="sqlite";delete process.env.NETLIFY;
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { parse } from "lossless-json";
import { normalizeAdmin, adminUsers, directory } from "../lib/directory";
import { authorized, guard, encrypt } from "../lib/security";
import { operatorForToken, supabaseSignIn } from "../lib/supabase";
import { saveTokens } from "../lib/goto";
import { helpMarkdown } from "../lib/help";
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "nts-directory-tests-"));
process.env.TOKEN_ENCRYPTION_KEY = "ab".repeat(32);
test("account int64 user keys are preserved and role evidence is conservative", () => {
    const record = parse('{"key":5277010418967541911,"firstName":"Test","adminRoles":[],"roleSetRoles":[]}');
    const user = normalizeAdmin(record as Parameters<typeof normalizeAdmin>[0]);
    assert.equal(user.userKey, "5277010418967541911");
    assert.equal(user.admin, "no");
    assert.equal(normalizeAdmin({ key: "123", adminRoles: ["NO_ACCESS"] }).admin, "unknown");
    assert.equal(normalizeAdmin({ key: "123", adminRoles: [], roleSetRoles: ["MANAGE_SETTINGS"] }).admin, "yes");
    assert.equal(normalizeAdmin({ key: "123", adminRoles: [], roleSetRoles: [], sysRoleSets: ["unresolved"] }).admin, "unknown");
});
test("demo directory includes logged-out non-admins and admins", async () => {
    process.env.GOTO_MODE = "demo";
    process.env.GOTO_ACCOUNT_KEY = "";
    const d = await directory();
    assert.equal(d.users.length, 4);
    assert.ok(d.users.some(u => u.admin === "yes" && !u.loggedInQueueIds.length));
    assert.ok(d.users.some(u => u.admin === "no" && !u.loggedInQueueIds.length));
    assert.equal(d.queues.length, 1);
    assert.equal(d.membershipComplete, true);
});
test("Admin API pagination uses offsets and keeps exact long keys across pages", async () => {
    process.env.GOTO_MODE = "live";
    process.env.GOTO_ACCOUNT_KEY = "123456789";
    (await saveTokens({ access_token: "test-only", expires_in: 3600 }));
    const original = globalThis.fetch;
    const urls: string[] = [];
    globalThis.fetch = async (input) => { const url = String(input); urls.push(url); const next = new URL(url).searchParams.get("offset") === "1"; return new Response(next ? '{"results":[{"key":5277010418967541912,"adminRoles":[],"roleSetRoles":[]}],"total":2}' : '{"results":[{"key":5277010418967541911,"adminRoles":[],"roleSetRoles":[]}],"total":2}', { status: 200 }); };
    try {
        const users = await adminUsers();
        assert.deepEqual(users.map(u => u.userKey), ["5277010418967541911", "5277010418967541912"]);
        assert.equal(urls.length, 2);
        assert.ok(urls[0].startsWith("https://api.getgo.com/admin/rest/v1/accounts/123456789/users"));
    }
    finally {
        globalThis.fetch = original;
        process.env.GOTO_MODE = "demo";
        process.env.GOTO_ACCOUNT_KEY = "";
    }
});
test("Supabase verifies the user and enabled operator record; viewers cannot mutate", async () => {
    process.env.AUTH_PROVIDER = "supabase";
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_PUBLISHABLE_KEY = "test-publishable";
    const original = globalThis.fetch;
    let enabled = true;
    let role = "viewer";
    const requests: string[] = [];
    globalThis.fetch = async (input) => { const url = String(input); requests.push(url); if (url.includes("/auth/v1/user"))
        return Response.json({ id: "test-operator", email: "operator@example.invalid" }); if (url.includes("/auth/v1/token"))
        return Response.json({ access_token: "test-access", expires_in: 3600 }); return Response.json(enabled ? [{ user_id: "test-operator", display_name: "Test operator", role, enabled: true }] : []); };
    try {
        assert.equal((await operatorForToken("test-access"))?.role, "viewer");
        const request = new Request("http://localhost:3000/api/control", { headers: { Origin: "http://localhost:3000", Cookie: `nts_supabase=${encrypt({ access: "test-access" })}` } });
        assert.ok(await authorized(request));
        await assert.rejects(() => guard(request, true), /Administrator access/);
        role = "administrator";
        assert.equal((await guard(request, true)).id, "test-operator");
        enabled = false;
        assert.equal(await authorized(request), false);
        await assert.rejects(() => supabaseSignIn("operator@example.invalid", "test-password"), /not an enabled/);
        assert.ok(requests.some(u => u.includes("user_id=eq.test-operator")));
    }
    finally {
        globalThis.fetch = original;
        process.env.AUTH_PROVIDER = "local";
        delete process.env.SUPABASE_URL;
        delete process.env.SUPABASE_PUBLISHABLE_KEY;
    }
});
test("creating an operator rolls back the auth user if access cannot be granted", async () => {
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_PUBLISHABLE_KEY = "p";
    process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
    const original = globalThis.fetch;
    const calls: string[] = [];
    globalThis.fetch = async (input, init) => {
        const url = String(input), method = init?.method || "GET";
        calls.push(`${method} ${url}`);
        if (url.endsWith("/auth/v1/admin/users") && method === "POST")
            return Response.json({ id: "11111111-1111-1111-1111-111111111111" });
        if (url.includes("/rest/v1/app_operators"))
            return new Response("{}", { status: 500 });
        return Response.json({});
    };
    try {
        const { createOperator, validatePassword } = await import("../lib/supabase");
        assert.throws(() => validatePassword("short"));
        await assert.rejects(() => createOperator("a@example.com", "long-enough-password", "A", "viewer"), /not created/);
        assert.ok(calls.some(c => c.startsWith("DELETE") && c.includes("/auth/v1/admin/users/1111")));
    }
    finally {
        globalThis.fetch = original;
        delete process.env.SUPABASE_URL;
        delete process.env.SUPABASE_PUBLISHABLE_KEY;
        delete process.env.SUPABASE_SECRET_KEY;
    }
});
test("downloaded help explains eligibility, uncertain outcomes, and storage boundaries", () => {
    const guide = helpMarkdown();
    assert.ok(guide.includes("permanent queue"));
    assert.ok(guide.includes("SQLite"));
    assert.ok(guide.includes("Supabase"));
    assert.ok(guide.includes("Uncertain"));
});
