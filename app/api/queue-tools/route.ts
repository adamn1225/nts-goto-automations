import { guard, errorResponse } from "@/lib/security";
import { queueTools } from "@/lib/queue-tools";
export async function GET(request: Request) {
  try {
    await guard(request);
    return Response.json(await queueTools(new URL(request.url).searchParams), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
