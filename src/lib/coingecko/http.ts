import { NextResponse } from "next/server";
import { CoinGeckoClientError } from "@/lib/coingecko/client";
import type { ApiErrorResponse } from "@/lib/coingecko/types";

export function jsonErrorResponse(err: unknown): NextResponse<ApiErrorResponse> {
  if (err instanceof CoinGeckoClientError) {
    const status = err.status >= 400 && err.status < 600 ? err.status : 502;
    const headers: Record<string, string> = {};
    if (err.retryAfterSeconds !== undefined) {
      headers["Retry-After"] = String(err.retryAfterSeconds);
    }

    return NextResponse.json(
      {
        error: err.message,
        status,
        ...(err.retryAfterSeconds !== undefined
          ? { retryAfterSeconds: err.retryAfterSeconds }
          : {}),
      },
      { status, headers },
    );
  }

  return NextResponse.json(
    {
      error: "Unexpected server error while fetching market data",
      status: 500,
    },
    { status: 500 },
  );
}
