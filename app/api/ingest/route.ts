import { NextResponse } from "next/server";
import { failure, readJson, limitSource } from "../../../lib/server/http";
import { ingest } from "../../../lib/server/ingest";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

export function OPTIONS() {
  return new Response(null, { status: 204, headers: cors });
}

export async function POST(request: Request) {
  try {
    await limitSource(request, "ingest", 1200);
    return NextResponse.json(
      await ingest(await readJson(request, 256 * 1024)),
      { headers: cors },
    );
  } catch (error) {
    const response = failure(error);
    response.headers.set("Access-Control-Allow-Origin", "*");
    response.headers.set("Access-Control-Expose-Headers", "Retry-After");
    return response;
  }
}
