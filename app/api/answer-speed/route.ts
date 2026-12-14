import { guard, errorResponse } from "@/lib/security";
import { answerSpeed } from "@/lib/answer-speed";

export async function GET(request: Request) {
  try {
    await guard(request);
    return Response.json(await answerSpeed(new URL(request.url).searchParams), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
