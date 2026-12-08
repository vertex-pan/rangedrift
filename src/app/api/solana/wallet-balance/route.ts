import { NextRequest, NextResponse } from "next/server";
import { isValidSolanaAddress } from "@/lib/coingecko/normalize";
import { fetchWalletBalances, SolanaRpcError } from "@/lib/solana/rpc";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const wallet = searchParams.get("wallet")?.trim() || "";
  const baseMint = searchParams.get("baseMint")?.trim() || "";
  const quoteMint = searchParams.get("quoteMint")?.trim() || "";

  if (
    !isValidSolanaAddress(wallet) ||
    !isValidSolanaAddress(baseMint) ||
    !isValidSolanaAddress(quoteMint)
  ) {
    return NextResponse.json(
      {
        error:
          "Valid Solana 'wallet', 'baseMint', and 'quoteMint' addresses are required",
        status: 400,
      },
      { status: 400 },
    );
  }

  try {
    const balances = await fetchWalletBalances(wallet, baseMint, quoteMint);
    return NextResponse.json(balances);
  } catch (err) {
    const status = err instanceof SolanaRpcError ? err.status : 502;
    const message =
      err instanceof Error ? err.message : "Failed to fetch wallet balances";
    return NextResponse.json({ error: message, status }, { status });
  }
}
