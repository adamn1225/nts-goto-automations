import { requireIntegrationOwner } from "@/lib/integration-owner";
import { guard, body, errorResponse } from "@/lib/security";
import { accountState, saveAccountState } from "@/lib/account";
import { discoverAccount } from "@/lib/discover-account";
export async function GET(request: Request) {
  try {
    await guard(request);
    return Response.json(await accountState(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
export async function POST(request: Request) {
  try {
    await requireIntegrationOwner(request, true);
    const b = await body(request);
    if (b.action === "discover") return Response.json(await discoverAccount());
    const d = await accountState();
    if (typeof b.key !== "string" || !d.accounts.some((a) => a.key === b.key))
      throw new Error("Select an account returned by GoTo.");
    await saveAccountState({ ...d, selected: b.key });
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
