import { guard, errorResponse } from "@/lib/security";
import { directory } from "@/lib/directory";
export async function GET(request: Request) {
  try {
    await guard(request);
    return Response.json(await directory(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
