import { NextResponse } from "next/server";
import { getCoinGeckoConfig } from "@/lib/coingecko/client";
import type { HealthApiResponse } from "@/lib/coingecko/types";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse<HealthApiResponse>> {
  const cg = getCoinGeckoConfig();
  const solanaRpc = process.env.SOLANA_RPC_URL?.trim() || "";
  const solanaNetwork = process.env.NEXT_PUBLIC_SOLANA_NETWORK?.trim() || "mainnet-beta";

  return NextResponse.json({
    status: "ok",
    coingecko: {
      mode: cg.mode,
      proKeyConfigured: cg.proKeyConfigured,
      demoKeyConfigured: cg.demoKeyConfigured,
      baseUrl: cg.baseUrl,
    },
    solana: {
      network: solanaNetwork,
      rpcConfigured: solanaRpc.length > 0,
    },
    timestamp: new Date().toISOString(),
  });
}
