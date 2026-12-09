import { inviteOperator, sendPasswordLink } from "@/lib/invitations";
import { guard, body, errorResponse } from "@/lib/security";
import { canManageOperator } from "@/lib/integration-owner";
import { audit } from "@/lib/db";
import { authProvider, listOperators, updateOperator } from "@/lib/supabase";
function requireSupabase() {
  if (authProvider() !== "supabase")
    throw new Error("Account management is available when AUTH_PROVIDER=supabase.");
}
export async function GET(request: Request) {
  try {
    const me = await guard(request);
    if (me.role !== "administrator")
      throw new Error("Administrator access is required for this action.");
    requireSupabase();
    return Response.json(
      {
        operators: (await listOperators()).map((o) => ({
          ...o,
          protected: !canManageOperator(me.id, o.id),
        })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return errorResponse(e);
  }
}
export async function POST(request: Request) {
  try {
    const me = await guard(request, true);
    requireSupabase();
    const b = await body(request);
    const text = (k: string) => {
      const v = b[k];
      if (typeof v !== "string") throw new Error(`Invalid ${k}.`);
      return v.trim();
    };
    const target = () => {
      const id = text("userId");
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Invalid account.");
      if (!canManageOperator(me.id, id))
        throw new Error("Only the integration owner can manage that account.");
      return id;
    };
    switch (b.action) {
      case "create": {
        const email = text("email").toLowerCase(),
          result = await inviteOperator(email, text("name"), text("role"));
        await audit("operator.created", `${email} (${text("role")}) created by ${me.id}`);
        await audit(
          `invitation.${result.mail.status}`,
          `${result.id}: ${result.mail.detail || "SendGrid accepted invitation"}`,
        );
        return Response.json({
          ...result,
          notice:
            result.mail.status === "accepted"
              ? "Invitation email accepted by SendGrid. The user will choose their own password."
              : `Account created, but email status is ${result.mail.status}. Use Resend invitation after checking SendGrid activity.`,
        });
      }
      case "update": {
        const id = target();
        // Prevent locking everyone out: admins cannot demote or disable themselves.
        if (
          id === me.id &&
          (b.enabled === false || (b.role !== undefined && b.role !== "administrator"))
        )
          throw new Error("You cannot disable or demote your own account.");
        await updateOperator(id, {
          role: b.role as string | undefined,
          enabled: b.enabled as boolean | undefined,
        });
        await audit(
          "operator.updated",
          `${id}: ${JSON.stringify({ role: b.role, enabled: b.enabled })} by ${me.id}`,
        );
        return Response.json({ ok: true });
      }
      case "send-password-link": {
        const id = target();
        const mail = await sendPasswordLink(id);
        await audit(
          "operator.password-link",
          `${id} by ${me.id}; email ${mail.status}${mail.detail ? `; ${mail.detail}` : ""}`,
        );
        return Response.json({
          mail,
          notice:
            mail.status === "accepted"
              ? "Password link accepted by SendGrid."
              : `Email ${mail.status}. Check SendGrid activity before resending.`,
        });
      }
      default:
        throw new Error("Unknown action.");
    }
  } catch (e) {
    return errorResponse(e);
  }
}
