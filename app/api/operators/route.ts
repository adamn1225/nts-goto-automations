import { guard, body, errorResponse } from "@/lib/security";
import { audit } from "@/lib/db";
import { authProvider, listOperators, createOperator, updateOperator, setOperatorPassword } from "@/lib/supabase";

function requireSupabase() {
  if (authProvider() !== "supabase") throw new Error("Account management is available when AUTH_PROVIDER=supabase.");
}
export async function GET(request: Request) {
  try {
    await guard(request, true);requireSupabase();
    return Response.json({ operators: await listOperators() }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return errorResponse(e); }
}
export async function POST(request: Request) {
  try {
    const me = await guard(request, true);requireSupabase();
    const b = await body(request);
    const text = (k: string) => { const v = b[k]; if (typeof v !== "string") throw new Error(`Invalid ${k}.`); return v.trim(); };
    const target = () => { const id = text("userId"); if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Invalid account."); return id; };
    switch (b.action) {
      case "create": {
        const email = text("email").toLowerCase(), id = await createOperator(email, String(b.password ?? ""), text("name"), text("role"));
        audit("operator.created", `${email} (${text("role")}) created by ${me.id}`);
        return Response.json({ id });
      }
      case "update": {
        const id = target();
        // Prevent locking everyone out: admins cannot demote or disable themselves.
        if (id === me.id && (b.enabled === false || (b.role !== undefined && b.role !== "administrator"))) throw new Error("You cannot disable or demote your own account.");
        await updateOperator(id, { role: b.role as string | undefined, enabled: b.enabled as boolean | undefined });
        audit("operator.updated", `${id}: ${JSON.stringify({ role: b.role, enabled: b.enabled })} by ${me.id}`);
        return Response.json({ ok: true });
      }
      case "reset-password": {
        const id = target();
        await setOperatorPassword(id, String(b.password ?? ""));
        audit("operator.password-reset", `${id} by ${me.id}`);
        return Response.json({ ok: true });
      }
      default: throw new Error("Unknown action.");
    }
  } catch (e) { return errorResponse(e); }
}
