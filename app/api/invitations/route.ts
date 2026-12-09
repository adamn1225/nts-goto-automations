import { config } from "@/lib/config";
import { beginPasswordSetup, completePasswordSetup, readSetupCookie } from "@/lib/invitations";
import { body, cookie, encrypt, errorResponse, requestCookie } from "@/lib/security";
import { authProvider, validatePassword } from "@/lib/supabase";
import { audit } from "@/lib/db";
export async function GET(request: Request) {
  try {
    readSetupCookie(requestCookie(request, "nts_setup"));
    return Response.json({ ready: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ ready: false }, { headers: { "Cache-Control": "no-store" } });
  }
}
export async function POST(request: Request) {
  try {
    if (authProvider() !== "supabase")
      throw new Error("Invitations require Supabase authentication.");
    if (request.headers.get("origin") !== (await config()).origin)
      throw new Error("Same-origin request required.");
    const b = await body(request);
    if (b.action === "verify") {
      // Validate before consuming the one-use link. GET requests never redeem invitations.
      validatePassword(b.password);
      const setup = await beginPasswordSetup(b.tokenHash, b.type);
      return Response.json(
        { ready: true },
        {
          headers: {
            "Set-Cookie": await cookie("nts_setup", encrypt(setup), 900),
            "Cache-Control": "no-store",
          },
        },
      );
    }
    if (b.action !== "password") throw new Error("Unknown invitation action.");
    const session = await completePasswordSetup(
      readSetupCookie(requestCookie(request, "nts_setup")),
      b.password,
    );
    await audit("operator.password-setup", session.operator.id);
    const headers = new Headers({ "Cache-Control": "no-store" });
    headers.append(
      "Set-Cookie",
      await cookie("nts_supabase", encrypt({ access: session.access }), session.seconds),
    );
    headers.append("Set-Cookie", await cookie("nts_setup", "", 0));
    return Response.json({ ok: true }, { headers });
  } catch (e) {
    return errorResponse(e);
  }
}
