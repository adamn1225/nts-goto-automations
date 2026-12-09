import { validateConnection } from "@/lib/validate-connection";
import { requireIntegrationOwner } from "@/lib/integration-owner";
import { config } from "@/lib/config";
import { verified, equal, cookie, errorResponse } from "@/lib/security";
import { exchange, saveTokens } from "@/lib/goto";
import { audit, lease, release, put } from "@/lib/db";
export async function GET(request: Request) {
  try {
    if ((await requireIntegrationOwner(request)).role !== "administrator")
      throw new Error("Administrator access is required to connect GoTo.");
    const url = new URL(request.url),
      state = url.searchParams.get("state") || "";
    const stored =
      request.headers
        .get("cookie")
        ?.split(";")
        .map((s) => s.trim())
        .find((s) => s.startsWith("nts_oauth="))
        ?.slice(10) || "";
    const payload = verified(state);
    if (!payload || Number(payload.split(":")[0]) < Date.now() || !equal(state, stored))
      throw new Error("OAuth state expired or did not match. Start the connection again.");
    const code = url.searchParams.get("code");
    if (!code) throw new Error("GoTo authorization was not completed.");
    const owner = await lease("token-refresh", 60000);
    if (!owner)
      throw new Error("Authorization is being refreshed. Start the connection again shortly.");
    try {
      const candidate = await exchange(
        new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri:
            process.env.GOTO_REDIRECT_URI || `${(await config()).origin}/api/goto/callback`,
        }),
      );
      const identity = await validateConnection(candidate.access_token);
      await saveTokens(candidate);
      await put("connection", "identity", identity);
    } finally {
      await release("token-refresh", owner);
    }
    try {
      const { discoverAccount } = await import("@/lib/discover-account");
      await discoverAccount();
    } catch {
      await audit("account.discovery_failed", "Use Discover accounts on the Connection tab.");
    }
    await audit("oauth.connected", "GoTo administrator authorization saved.");
    return new Response(null, {
      status: 302,
      headers: {
        Location: (await config()).origin,
        "Set-Cookie": await cookie("nts_oauth", "", 0),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
