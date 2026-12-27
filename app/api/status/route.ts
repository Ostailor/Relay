import type { NextRequest } from "next/server";
import { status } from "../../../lib/server/dashboard";
import { failure } from "../../../lib/server/http";

export async function GET(request: NextRequest) {
  try {
    return Response.json(
      await status(request.nextUrl.searchParams.get("projectId")),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return failure(error);
  }
}
