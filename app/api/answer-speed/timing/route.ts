import { guard, body, errorResponse } from "@/lib/security";
import { answerTimings } from "@/lib/answer-speed";

export async function POST(request: Request) {
  try {
    await guard(request);
    return Response.json(await answerTimings(await body(request)), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
