import type { DexId } from "@/lib/constants";

export type SolanaCluster = "mainnet-beta" | "devnet";

export function getDexPoolDeepLink(dexId: DexId, poolAddress: string): string {
  const cleanPool = encodeURIComponent(poolAddress.trim());
  if (dexId === "raydium") {
    return `https://raydium.io/clmm/create-position/?pool_id=${cleanPool}`;
  }
  if (dexId === "orca") {
    return `https://www.orca.so/pools/${cleanPool}`;
  }
  return `https://app.meteora.ag/dlmm/${cleanPool}`;
}

export function getSolanaExplorerAddressUrl(
  address: string,
  cluster: SolanaCluster = "mainnet-beta",
): string {
  const clean = encodeURIComponent(address.trim());
  return cluster === "devnet"
    ? `https://explorer.solana.com/address/${clean}?cluster=devnet`
    : `https://explorer.solana.com/address/${clean}`;
}

export function getSolanaExplorerTxUrl(
  signature: string,
  cluster: SolanaCluster = "devnet",
): string {
  const clean = encodeURIComponent(signature.trim());
  return cluster === "devnet"
    ? `https://explorer.solana.com/tx/${clean}?cluster=devnet`
    : `https://explorer.solana.com/tx/${clean}`;
}
