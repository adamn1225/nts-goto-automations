import { config } from "@/lib/config";
import { identity, body, errorResponse, requestCookie } from "@/lib/security";
import { audit } from "@/lib/db";
import { authProvider, changeOwnPassword } from "@/lib/supabase";
export async function POST(request: Request) {
    try {
        if (request.headers.get("origin") !== new URL((await config()).origin).origin)
            throw new Error("Same-origin request required.");
        const user = await identity(request);
        if (!user)
            throw new Error("AUTH_REQUIRED");
        if (authProvider() !== "supabase")
            throw new Error("Password changes are available when AUTH_PROVIDER=supabase.");
        const b = await body(request);
        if (typeof b.current !== "string" || typeof b.next !== "string")
            throw new Error("Current and new password are required.");
        await changeOwnPassword(requestCookie(request, "nts_supabase"), b.current, b.next);
        (await audit("operator.password-changed", user.id));
        return Response.json({ ok: true });
    }
    catch (e) {
        return errorResponse(e);
    }
}
