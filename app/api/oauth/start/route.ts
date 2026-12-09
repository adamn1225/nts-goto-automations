import { requireIntegrationOwner } from "@/lib/integration-owner";
import { randomBytes } from "node:crypto";
import { config } from "@/lib/config";
import { sign, cookie, errorResponse } from "@/lib/security";
export async function GET(request: Request) {
  try {
    if ((await requireIntegrationOwner(request)).role !== "administrator")
      throw new Error("Administrator access is required to connect GoTo.");
    if ((await config()).mode !== "live")
      throw new Error("Switch GOTO_MODE to live on the server before connecting.");
    if (
      !process.env.GOTO_CLIENT_ID ||
      !process.env.GOTO_CLIENT_SECRET ||
      !process.env.TOKEN_ENCRYPTION_KEY
    )
      throw new Error("Configure the OAuth client and token encryption key on the server first.");
    const state = sign(`${Date.now() + 600000}:${randomBytes(24).toString("hex")}`);
    const url = new URL("https://authentication.logmeininc.com/oauth/authorize");
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: process.env.GOTO_CLIENT_ID,
      redirect_uri: process.env.GOTO_REDIRECT_URI || `${(await config()).origin}/api/goto/callback`,
      scope:
        process.env.GOTO_SCOPES ||
        "identity: users.v1.read users.v1.lines.read voice-admin.v1.read voice-admin.v1.write cr.v1.read queue-caller.v1.read",
      state,
    }).toString();
    return new Response(null, {
      status: 302,
      headers: {
        Location: url.toString(),
        "Set-Cookie": await cookie("nts_oauth", state, 600),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
