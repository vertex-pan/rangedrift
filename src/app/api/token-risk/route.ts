import { NextRequest, NextResponse } from "next/server";
import { fetchTokenRisk } from "@/lib/coingecko/endpoints";
import { jsonErrorResponse } from "@/lib/coingecko/http";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const mint = searchParams.get("mint")?.trim();
  const poolCreatedAt = searchParams.get("poolCreatedAt")?.trim() || null;

  if (!mint) {
    return NextResponse.json(
      { error: "Missing required query parameter 'mint'", status: 400 },
      { status: 400 },
    );
  }

  try {
    const payload = await fetchTokenRisk(mint, poolCreatedAt);
    return NextResponse.json(payload);
  } catch (err) {
    return jsonErrorResponse(err);
  }
}
