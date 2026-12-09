import { guard, errorResponse } from "@/lib/security";
import { helpMarkdown } from "@/lib/help";
export async function GET(request: Request) {
  try {
    request.headers.get("cookie");
    await guard(request);
    return new Response(helpMarkdown(), {
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": "attachment; filename=nts-queue-operations-user-guide.md",
        "Cache-Control": "no-store",
        Vary: "Cookie",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
