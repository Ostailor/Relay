import { act } from "../../../lib/server/actions";
import { NextResponse, type NextRequest } from "next/server";
import { dashboard } from "../../../lib/server/dashboard";
import {
  ApiError,
  failure,
  readJson,
  limitSource,
} from "../../../lib/server/http";

const cookie = "relay_session";
export async function GET(request: NextRequest) {
  try {
    return NextResponse.json(
      await dashboard(
        request.nextUrl.searchParams,
        request.cookies.get(cookie)?.value,
      ),
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const origin = request.headers.get("origin");
    if (
      origin &&
      (origin === "null" ||
        new URL(origin).host !== request.headers.get("host"))
    ) {
      throw new ApiError(403, "Cross-site dashboard changes are not allowed.");
    }
    if (
      request.headers.get("content-type")?.split(";")[0] !== "application/json"
    ) {
      throw new ApiError(415, "Use application/json.");
    }
    await limitSource(request, "dashboard", 120);
    const { session, clearSession, ...result } = await act(
      await readJson(request, 32768),
      request.cookies.get(cookie)?.value,
    );
    const response = NextResponse.json(result);
    if (session || clearSession)
      response.cookies.set(cookie, session ?? "", {
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        maxAge: clearSession ? 0 : 30 * 86400,
        secure:
          !!process.env.VERCEL ||
          request.nextUrl.protocol === "https:" ||
          request.headers.get("x-forwarded-proto") === "https",
      });
    return response;
  } catch (error) {
    return failure(error);
  }
}
