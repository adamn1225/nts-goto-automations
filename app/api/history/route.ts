import { guard, body, errorResponse } from "@/lib/security";
import { history, requireHistoryScope } from "@/lib/history";
import { gotoRequest } from "@/lib/goto";
import { config } from "@/lib/config";
import { analyze, type DetailedReport } from "@/lib/evidence";
import { put, audit } from "@/lib/db";
export async function GET(request: Request) {
  try {
    await guard(request);
    return Response.json(await history(new URL(request.url).searchParams), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
export async function POST(request: Request) {
  try {
    const operator = await guard(request, true);
    const b = await body(request);
    if (typeof b.id !== "string" || !b.id || b.id.length > 200)
      throw new Error("Select a conversation to analyze.");
    if ((await config()).mode !== "live")
      throw new Error("Connect GoTo to fetch real call observations.");
    await requireHistoryScope("cr.v1.read");
    const report = await gotoRequest<DetailedReport>(
      `/call-events-report/v1/reports/${encodeURIComponent(b.id)}`,
    );
    if (report.accountKey !== (await config()).account)
      throw new Error("Report belongs to a different account.");
    const observations = analyze(report);
    await put("evidence", report.conversationSpaceId, observations);
    await audit(
      "history.analyzed",
      `${operator.id}: ${report.conversationSpaceId}; ${observations.length} observations`,
    );
    return Response.json({ count: observations.length });
  } catch (e) {
    return errorResponse(e);
  }
}
