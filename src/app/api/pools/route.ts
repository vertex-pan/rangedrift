import { NextRequest, NextResponse } from "next/server";
import {
  fetchPoolsForCuratedPair,
  fetchPoolsForCustomQuery,
} from "@/lib/coingecko/endpoints";
import { jsonErrorResponse } from "@/lib/coingecko/http";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const pair = searchParams.get("pair")?.trim();
  const query = searchParams.get("query")?.trim();

  if (!pair && !query) {
    return NextResponse.json(
      {
        error: "Provide either 'pair' (e.g. sol-usdc) or 'query' (Solana mint or pool address)",
        status: 400,
      },
      { status: 400 },
    );
  }

  try {
    const payload = pair
      ? await fetchPoolsForCuratedPair(pair)
      : await fetchPoolsForCustomQuery(query!);
    return NextResponse.json(payload);
  } catch (err) {
    return jsonErrorResponse(err);
  }
}
