import { createHmac, timingSafeEqual, createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { config } from "./config";
function key() {
    const value = process.env.SESSION_SECRET;
    if (!value || value.length < 32)
        throw new Error("Set SESSION_SECRET to at least 32 random characters.");
    return value;
}
export function equal(a: string, b: string) {
    const x = Buffer.from(a), y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
}
export function sign(value: string) { return `${value}.${createHmac("sha256", key()).update(value).digest("base64url")}`; }
export function verified(value: string | undefined): string | undefined {
    if (!value)
        return;
    const point = value.lastIndexOf(".");
    if (point < 0)
        return;
    const content = value.slice(0, point);
    return equal(sign(content), value) ? content : undefined;
}
export async function identity(request: Request): Promise<{
    id: string;
    label: string;
    role: "administrator" | "viewer";
} | undefined> {
    if (process.env.AUTH_PROVIDER === "supabase") {
        const { supabaseOperator } = await import("./supabase");
        return supabaseOperator(requestCookie(request, "nts_supabase"));
    }
    if ((await config()).mode === "demo")
        return { id: "demo-admin", label: "Demo administrator", role: "administrator" };
    if (await authorizedLocal(request))
        return { id: "local-admin", label: "Local administrator", role: "administrator" };
}
function authorizedLocal(request: Request) {
    if (!process.env.ADMIN_PASSWORD || !process.env.SESSION_SECRET)
        return false;
    const cookie = request.headers.get("cookie")?.split(";").map(s => s.trim()).find(s => s.startsWith("nts_session="))?.slice(12);
    const expiry = verified(cookie);
    return !!expiry && Number(expiry) > Date.now();
}
export async function authorized(request: Request) { return !!(await identity(request)); }
export function requestCookie(request: Request, name: string) { return request.headers.get("cookie")?.split(";").map(s => s.trim()).find(s => s.startsWith(`${name}=`))?.slice(name.length + 1); }
export async function guard(request: Request, mutation = false) {
    const user = await identity(request);
    if (!user)
        throw new Error("AUTH_REQUIRED");
    if (mutation && user.role !== "administrator")
        throw new Error("Administrator access is required for this action.");
    if (mutation && request.headers.get("origin") !== new URL((await config()).origin).origin)
        throw new Error("Same-origin request required.");
    return user;
}
export async function cookie(name: string, value: string, maxAge: number) {
    return `${name}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${(await config()).origin.startsWith("https:") ? "; Secure" : ""}`;
}
function encryptionKey() {
    const v = Buffer.from(process.env.TOKEN_ENCRYPTION_KEY || "", "hex");
    if (v.length !== 32)
        throw new Error("Set TOKEN_ENCRYPTION_KEY to 32 random bytes in hex.");
    return v;
}
export function encrypt(value: unknown) {
    const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
    const bytes = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
    return [iv, cipher.getAuthTag(), bytes].map(b => b.toString("base64url")).join(".");
}
export function decrypt<T>(value: string): T {
    const [iv, tag, bytes] = value.split(".").map(s => Buffer.from(s, "base64url"));
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
    decipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([decipher.update(bytes), decipher.final()]).toString()) as T;
}
export async function body(request: Request): Promise<Record<string, unknown>> {
    const reader = request.body?.getReader();
    if (!reader)
        throw new Error("JSON body required.");
    let size = 0;
    const chunks: Uint8Array[] = [];
    while (true) {
        const r = await reader.read();
        if (r.done)
            break;
        size += r.value.length;
        if (size > 1048576) {
            await reader.cancel();
            throw new Error("Request exceeds 1 MiB.");
        }
        chunks.push(r.value);
    }
    const result = JSON.parse(Buffer.concat(chunks).toString());
    if (!result || Array.isArray(result) || typeof result !== "object")
        throw new Error("JSON object required.");
    return result;
}
export function errorResponse(error: unknown) {
    const message = error instanceof Error ? error.message : "Request failed.";
    return Response.json({ error: message }, { status: message === "AUTH_REQUIRED" ? 401 : 400 });
}
