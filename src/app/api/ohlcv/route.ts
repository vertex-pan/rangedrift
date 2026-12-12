import { NextRequest, NextResponse } from "next/server";
import { fetchPoolOhlcv } from "@/lib/coingecko/endpoints";
import { jsonErrorResponse } from "@/lib/coingecko/http";

export const dynamic = "force-dynamic";

function parseDays(raw: string | null): 7 | 14 | 30 | null {
  if (!raw) return 30;
  if (raw === "7") return 7;
  if (raw === "14") return 14;
  if (raw === "30") return 30;
  return null;
}

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const pool = searchParams.get("pool")?.trim();
  const days = parseDays(searchParams.get("days")?.trim() ?? null);
  const tokenParam = searchParams.get("token")?.trim().toLowerCase();
  const token: "base" | "quote" = tokenParam === "quote" ? "quote" : "base";
  const currencyParam = searchParams.get("currency")?.trim().toLowerCase();
  const currency: "usd" | "token" = currencyParam === "token" ? "token" : "usd";

  if (!pool) {
    return NextResponse.json(
      { error: "Missing required query parameter 'pool'", status: 400 },
      { status: 400 },
    );
  }

  if (!days) {
    return NextResponse.json(
      { error: "Parameter 'days' must be 7, 14, or 30", status: 400 },
      { status: 400 },
    );
  }

  try {
    const payload = await fetchPoolOhlcv(pool, days, token, currency);
    return NextResponse.json(payload);
  } catch (err) {
    return jsonErrorResponse(err);
  }
}
