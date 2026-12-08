import { NextRequest, NextResponse } from "next/server";
import { isValidSolanaAddress } from "@/lib/coingecko/normalize";
import {
  fetchPoolOnChainTelemetry,
  SolanaRpcError,
} from "@/lib/solana/rpc";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const pool = searchParams.get("pool")?.trim() || "";
  const baseMint = searchParams.get("baseMint")?.trim() || "";
  const solPriceParam = searchParams.get("solPriceUsd")?.trim();

  if (!isValidSolanaAddress(pool) || !isValidSolanaAddress(baseMint)) {
    return NextResponse.json(
      {
        error: "Valid Solana 'pool' and 'baseMint' addresses are required",
        status: 400,
      },
      { status: 400 },
    );
  }

  let solPriceOverride: number | null = null;
  if (solPriceParam) {
    const parsed = Number(solPriceParam);
    if (Number.isFinite(parsed) && parsed > 0) {
      solPriceOverride = parsed;
    }
  }

  try {
    const telemetry = await fetchPoolOnChainTelemetry(
      pool,
      baseMint,
      solPriceOverride,
    );
    return NextResponse.json(telemetry);
  } catch (err) {
    const status = err instanceof SolanaRpcError ? err.status : 502;
    const message =
      err instanceof Error ? err.message : "Failed to query Solana RPC";
    return NextResponse.json({ error: message, status }, { status });
  }
}
