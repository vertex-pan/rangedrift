import { Buffer } from "buffer";
import { PublicKey } from "@solana/web3.js";
import {
  DEX_DISPLAY_NAME,
  SOLANA_MINTS,
  type DexId,
} from "@/lib/constants";
import { fetchOnchainJson } from "@/lib/coingecko/client";

export const CLMM_PROGRAM_IDS: Readonly<Record<string, DexId>> = {
  CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK: "raydium",
  whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc: "orca",
  LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo: "meteora",
};

const DEFAULT_SOLANA_RPC_URL = "https://api.mainnet-beta.solana.com";
const FALLBACK_SOLANA_RPC_URL = "https://solana-rpc.publicnode.com";
const RPC_TIMEOUT_MS = 10_000;
const TELEMETRY_CACHE_TTL_MS = 30_000;
const MAX_TELEMETRY_CACHE_ENTRIES = 300;
const POOL_FEE_CACHE_TTL_MS = 600_000;
const AMM_CONFIG_FEE_CACHE_TTL_MS = 3_600_000;
const MAX_FEE_CACHE_ENTRIES = 500;

export const ORCA_WHIRLPOOL_PROGRAM_ID = "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc";
export const METEORA_DLMM_PROGRAM_ID = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";
export const RAYDIUM_CLMM_PROGRAM_ID = "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK";

export function decodeOnChainPoolFeeBps(
  owner: string,
  data: Buffer,
): number | null {
  if (owner === ORCA_WHIRLPOOL_PROGRAM_ID && data.length >= 47) {
    // Orca Whirlpool: 8 disc + 32 whirlpoolsConfig + 1 bump + 2 tickSpacing + 2 tickSpacingSeed = offset 45 (u16 LE, 1/100th of bps)
    const feeRate = data.readUInt16LE(45);
    const bps = Number((feeRate / 100).toFixed(2));
    return bps > 0 && bps <= 1000 ? bps : null;
  }

  if (owner === METEORA_DLMM_PROGRAM_ID && data.length >= 82) {
    // Meteora LbPair: 8 disc + StaticParameters(baseFactor u16 at offset 8), binStep u16 at offset 80
    // Base fee rate = baseFactor * binStep * 10^-8 => bps = (baseFactor * binStep) / 10_000
    const baseFactor = data.readUInt16LE(8);
    const binStep = data.readUInt16LE(80);
    const bps = Number(((baseFactor * binStep) / 10_000).toFixed(2));
    return bps > 0 && bps <= 1000 ? bps : null;
  }

  return null;
}

export function extractRaydiumAmmConfigAddress(data: Buffer): string | null {
  // Raydium CLMM PoolState: 8 disc + 1 bump + 32 ammConfig pubkey
  if (data.length < 41) return null;
  try {
    return new PublicKey(data.subarray(9, 41)).toBase58();
  } catch {
    return null;
  }
}

export function decodeRaydiumAmmConfigFeeBps(data: Buffer): number | null {
  // Raydium AmmConfig: 8 disc + 1 bump + 2 index + 32 owner + 4 protocolFeeRate + 4 tradeFeeRate (offset 47 u32 LE, 1/100th of bps)
  if (data.length < 51) return null;
  const tradeFeeRate = data.readUInt32LE(47);
  const bps = Number((tradeFeeRate / 100).toFixed(2));
  return bps > 0 && bps <= 1000 ? bps : null;
}

const globalFeeCache = globalThis as typeof globalThis & {
  __rangedriftPoolFeeCache?: Map<string, { feeBps: number; expiresAt: number }>;
  __rangedriftAmmConfigFeeCache?: Map<string, { feeBps: number; expiresAt: number }>;
};

const poolFeeCache =
  globalFeeCache.__rangedriftPoolFeeCache ??
  (globalFeeCache.__rangedriftPoolFeeCache = new Map());

const ammConfigFeeCache =
  globalFeeCache.__rangedriftAmmConfigFeeCache ??
  (globalFeeCache.__rangedriftAmmConfigFeeCache = new Map());

function setBoundedFeeCache(
  cache: Map<string, { feeBps: number; expiresAt: number }>,
  key: string,
  feeBps: number,
  ttlMs: number,
  nowMs: number,
) {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= MAX_FEE_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { feeBps, expiresAt: nowMs + ttlMs });
}

interface MultipleAccountsResult {
  value: Array<{
    owner?: string;
    data?: [string, string] | string;
  } | null>;
}

export async function fetchOnChainPoolFeeBpsMap(
  poolAddresses: readonly string[],
): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  const nowMs = Date.now();
  const uncached: string[] = [];

  for (const addr of poolAddresses) {
    const cached = poolFeeCache.get(addr);
    if (cached && nowMs < cached.expiresAt) {
      result.set(addr, cached.feeBps);
    } else if (addr) {
      uncached.push(addr);
    }
  }

  if (uncached.length === 0) return result;

  try {
    const res = await callSolanaRpc<MultipleAccountsResult>(
      "getMultipleAccounts",
      [uncached, { encoding: "base64" }],
    );

    const raydiumPending: Array<{ poolAddr: string; configAddr: string }> = [];

    for (let i = 0; i < uncached.length; i += 1) {
      const poolAddr = uncached[i];
      const acct = res?.value?.[i];
      if (!acct?.owner || !Array.isArray(acct.data) || !acct.data[0]) continue;

      const buf = Buffer.from(acct.data[0], "base64");
      if (acct.owner === RAYDIUM_CLMM_PROGRAM_ID) {
        const configAddr = extractRaydiumAmmConfigAddress(buf);
        if (configAddr) {
          const cachedCfg = ammConfigFeeCache.get(configAddr);
          if (cachedCfg && nowMs < cachedCfg.expiresAt) {
            result.set(poolAddr, cachedCfg.feeBps);
            setBoundedFeeCache(poolFeeCache, poolAddr, cachedCfg.feeBps, POOL_FEE_CACHE_TTL_MS, nowMs);
          } else {
            raydiumPending.push({ poolAddr, configAddr });
          }
        }
      } else {
        const feeBps = decodeOnChainPoolFeeBps(acct.owner, buf);
        if (feeBps !== null) {
          result.set(poolAddr, feeBps);
          setBoundedFeeCache(poolFeeCache, poolAddr, feeBps, POOL_FEE_CACHE_TTL_MS, nowMs);
        }
      }
    }

    if (raydiumPending.length > 0) {
      const uniqueConfigs = Array.from(new Set(raydiumPending.map((r) => r.configAddr)));
      const cfgRes = await callSolanaRpc<MultipleAccountsResult>(
        "getMultipleAccounts",
        [uniqueConfigs, { encoding: "base64" }],
      );

      const cfgFees = new Map<string, number>();
      for (let i = 0; i < uniqueConfigs.length; i += 1) {
        const cfgAddr = uniqueConfigs[i];
        const cfgAcct = cfgRes?.value?.[i];
        if (!Array.isArray(cfgAcct?.data) || !cfgAcct.data[0]) continue;
        const cfgBuf = Buffer.from(cfgAcct.data[0], "base64");
        const feeBps = decodeRaydiumAmmConfigFeeBps(cfgBuf);
        if (feeBps !== null) {
          cfgFees.set(cfgAddr, feeBps);
          setBoundedFeeCache(ammConfigFeeCache, cfgAddr, feeBps, AMM_CONFIG_FEE_CACHE_TTL_MS, nowMs);
        }
      }

      for (const item of raydiumPending) {
        const feeBps = cfgFees.get(item.configAddr);
        if (feeBps !== undefined) {
          result.set(item.poolAddr, feeBps);
          setBoundedFeeCache(poolFeeCache, item.poolAddr, feeBps, POOL_FEE_CACHE_TTL_MS, nowMs);
        }
      }
    }
  } catch {
    // Non-fatal: fall back gracefully to API/default fee tiers if RPC is rate-limited
  }

  return result;
}

export function sanitizeRpcErrorMessage(raw: string): string {
  return raw
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[RPC_URL]")
    .replace(/(api[-_]?key|token|secret)[=:\s]+[^\s&,"']+/gi, "$1=[REDACTED]")
    .slice(0, 200);
}

export interface ProgramOwnerMatch {
  verified: boolean;
  dexId: DexId | null;
  protocolName: string | null;
}

export interface RebalanceFeeEstimate {
  priorityFeeMicroLamportsP75: number;
  computeUnitsPerRebalance: number;
  baseSignatureFeeLamports: number;
  estimatedRebalanceLamports: number;
  estimatedRebalanceFeeSol: number;
  estimatedRebalanceFeeUsd: number | null;
}

export interface PoolTelemetryResponse {
  poolAddress: string;
  baseMint: string;
  verifiedOnChain: boolean;
  programOwner: string | null;
  matchedProtocol: DexId | null;
  matchedProtocolName: string | null;
  poolLamports: number | null;
  baseMintDecimals: number | null;
  mintAuthorityActive: boolean | null;
  freezeAuthorityActive: boolean | null;
  solPriceUsd: number | null;
  priorityFeeMicroLamportsP75: number;
  estimatedRebalanceFeeSol: number;
  estimatedRebalanceFeeUsd: number | null;
  rpcCluster: string;
  fetchedAt: string;
  cached: boolean;
}

export interface WalletTokenBalance {
  mint: string;
  uiAmount: number;
  decimals: number;
}

export interface WalletBalanceResponse {
  wallet: string;
  nativeSol: number;
  baseBalance: WalletTokenBalance;
  quoteBalance: WalletTokenBalance;
  fetchedAt: string;
}

export class SolanaRpcError extends Error {
  readonly status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = "SolanaRpcError";
    this.status = status;
  }
}

export function matchClmmProgramOwner(
  owner: string | null | undefined,
): ProgramOwnerMatch {
  if (!owner) {
    return { verified: false, dexId: null, protocolName: null };
  }
  const dexId = CLMM_PROGRAM_IDS[owner.trim()] ?? null;
  if (!dexId) {
    return { verified: false, dexId: null, protocolName: null };
  }
  return {
    verified: true,
    dexId,
    protocolName: DEX_DISPLAY_NAME[dexId],
  };
}

export function computeRebalanceFeeEstimate(
  priorityFeesMicroLamports: readonly number[],
  solPriceUsd: number | null,
): RebalanceFeeEstimate {
  const valid = priorityFeesMicroLamports
    .filter((n) => Number.isFinite(n) && n >= 0)
    .sort((a, b) => a - b);

  const p75 =
    valid.length > 0
      ? valid[Math.min(valid.length - 1, Math.floor(valid.length * 0.75))]
      : 1_000;

  // 1 full rebalance = close position + swap + open position (~350k CU + 2 tx signatures)
  const computeUnitsPerRebalance = 350_000;
  const baseSignatureFeeLamports = 10_000;
  const priorityLamports = Math.ceil((p75 * computeUnitsPerRebalance) / 1_000_000);
  const estimatedRebalanceLamports = baseSignatureFeeLamports + priorityLamports;
  const estimatedRebalanceFeeSol = estimatedRebalanceLamports / 1_000_000_000;

  const estimatedRebalanceFeeUsd =
    solPriceUsd !== null && Number.isFinite(solPriceUsd) && solPriceUsd > 0
      ? Number((estimatedRebalanceFeeSol * solPriceUsd).toFixed(5))
      : null;

  return {
    priorityFeeMicroLamportsP75: Math.round(p75),
    computeUnitsPerRebalance,
    baseSignatureFeeLamports,
    estimatedRebalanceLamports,
    estimatedRebalanceFeeSol,
    estimatedRebalanceFeeUsd,
  };
}

function getRpcUrls(): string[] {
  const configured = process.env.SOLANA_RPC_URL?.trim();
  if (configured) {
    return [configured, FALLBACK_SOLANA_RPC_URL];
  }
  return [DEFAULT_SOLANA_RPC_URL, FALLBACK_SOLANA_RPC_URL];
}

async function callSolanaRpc<T>(
  method: string,
  params: unknown[],
): Promise<T> {
  const urls = getRpcUrls();
  let lastError: Error | null = null;

  for (const url of urls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), RPC_TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method,
          params,
        }),
        signal: controller.signal,
        cache: "no-store",
      });

      if (!response.ok) {
        lastError = new SolanaRpcError(
          `Solana RPC HTTP ${response.status}`,
          response.status === 429 ? 429 : 502,
        );
        continue;
      }

      const json = (await response.json()) as {
        result?: T;
        error?: { message?: string };
      };
      if (json.error) {
        lastError = new SolanaRpcError(
          sanitizeRpcErrorMessage(json.error.message || "Solana RPC returned an error"),
          502,
        );
        continue;
      }
      return json.result as T;
    } catch (err) {
      lastError =
        err instanceof Error
          ? new SolanaRpcError(sanitizeRpcErrorMessage(err.message), 502)
          : new SolanaRpcError("Solana RPC request failed", 502);
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError ?? new SolanaRpcError("Solana RPC unavailable", 502);
}

interface CacheBucket<T> {
  data: T;
  expiresAt: number;
}

const globalRpcCache = globalThis as typeof globalThis & {
  __rangedriftRpcCache?: Map<string, CacheBucket<PoolTelemetryResponse>>;
};

const telemetryCache =
  globalRpcCache.__rangedriftRpcCache ??
  (globalRpcCache.__rangedriftRpcCache = new Map());

async function resolveSolPriceUsd(provided?: number | null): Promise<number | null> {
  if (provided !== null && provided !== undefined && Number.isFinite(provided) && provided > 0) {
    return provided;
  }
  try {
    const res = await fetchOnchainJson<{
      data?: { attributes?: { price_usd?: string | null } };
    }>(`/networks/solana/tokens/${SOLANA_MINTS.SOL}`, 120_000);
    const parsed = Number(res.data?.data?.attributes?.price_usd);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export async function fetchPoolOnChainTelemetry(
  poolAddress: string,
  baseMint: string,
  solPriceOverride?: number | null,
): Promise<PoolTelemetryResponse> {
  const cacheKey = `${poolAddress}:${baseMint}`;
  const cached = telemetryCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return { ...cached.data, cached: true };
  }

  const [poolAccountRes, mintAccountRes, feesRes, solPriceUsd] = await Promise.all([
    callSolanaRpc<{
      value: { owner?: string; lamports?: number } | null;
    }>("getAccountInfo", [poolAddress, { encoding: "base64" }]),
    callSolanaRpc<{
      value: {
        data?: {
          parsed?: {
            info?: {
              decimals?: number;
              mintAuthority?: string | null;
              freezeAuthority?: string | null;
            };
          };
        };
      } | null;
    }>("getAccountInfo", [baseMint, { encoding: "jsonParsed" }]),
    callSolanaRpc<Array<{ prioritizationFee?: number }>>(
      "getRecentPrioritizationFees",
      [[poolAddress]],
    ).catch(() => []),
    resolveSolPriceUsd(solPriceOverride),
  ]);

  const owner = poolAccountRes?.value?.owner ?? null;
  const match = matchClmmProgramOwner(owner);
  const mintInfo = mintAccountRes?.value?.data?.parsed?.info;
  const decimalsRaw = mintInfo?.decimals;
  const baseMintDecimals =
    typeof decimalsRaw === "number" && Number.isFinite(decimalsRaw)
      ? decimalsRaw
      : null;
  const mintAuthorityActive =
    mintInfo !== undefined
      ? typeof mintInfo.mintAuthority === "string" && mintInfo.mintAuthority.length > 0
      : null;
  const freezeAuthorityActive =
    mintInfo !== undefined
      ? typeof mintInfo.freezeAuthority === "string" && mintInfo.freezeAuthority.length > 0
      : null;

  const feeValues = Array.isArray(feesRes)
    ? feesRes
        .map((item) => item?.prioritizationFee)
        .filter((v): v is number => typeof v === "number")
    : [];

  const feeEstimate = computeRebalanceFeeEstimate(feeValues, solPriceUsd);

  const payload: PoolTelemetryResponse = {
    poolAddress,
    baseMint,
    verifiedOnChain: match.verified,
    programOwner: owner,
    matchedProtocol: match.dexId,
    matchedProtocolName: match.protocolName,
    poolLamports: poolAccountRes?.value?.lamports ?? null,
    baseMintDecimals,
    mintAuthorityActive,
    freezeAuthorityActive,
    solPriceUsd,
    priorityFeeMicroLamportsP75: feeEstimate.priorityFeeMicroLamportsP75,
    estimatedRebalanceFeeSol: feeEstimate.estimatedRebalanceFeeSol,
    estimatedRebalanceFeeUsd: feeEstimate.estimatedRebalanceFeeUsd,
    rpcCluster: process.env.NEXT_PUBLIC_SOLANA_NETWORK?.trim() || "mainnet-beta",
    fetchedAt: new Date().toISOString(),
    cached: false,
  };

  const nowMs = Date.now();
  if (telemetryCache.has(cacheKey)) {
    telemetryCache.delete(cacheKey);
  } else if (telemetryCache.size >= MAX_TELEMETRY_CACHE_ENTRIES) {
    for (const [k, v] of telemetryCache.entries()) {
      if (nowMs >= v.expiresAt) telemetryCache.delete(k);
    }
    if (telemetryCache.size >= MAX_TELEMETRY_CACHE_ENTRIES) {
      const oldestKey = telemetryCache.keys().next().value;
      if (oldestKey !== undefined) telemetryCache.delete(oldestKey);
    }
  }

  telemetryCache.set(cacheKey, {
    data: payload,
    expiresAt: nowMs + TELEMETRY_CACHE_TTL_MS,
  });

  return payload;
}

interface ParsedTokenAccountsResult {
  value: Array<{
    account?: {
      data?: {
        parsed?: {
          info?: {
            tokenAmount?: {
              uiAmount?: number | null;
              decimals?: number;
            };
          };
        };
      };
    };
  }>;
}

function sumSplAccounts(
  res: ParsedTokenAccountsResult | null | undefined,
  defaultDecimals: number,
): { uiAmount: number; decimals: number } {
  let uiAmount = 0;
  let decimals = defaultDecimals;
  for (const item of res?.value ?? []) {
    const tokenAmount = item.account?.data?.parsed?.info?.tokenAmount;
    const amt = tokenAmount?.uiAmount;
    if (typeof amt === "number" && Number.isFinite(amt)) {
      uiAmount += amt;
    }
    if (typeof tokenAmount?.decimals === "number") {
      decimals = tokenAmount.decimals;
    }
  }
  return { uiAmount, decimals };
}

export async function fetchWalletBalances(
  walletAddress: string,
  baseMint: string,
  quoteMint: string,
): Promise<WalletBalanceResponse> {
  const [balanceRes, baseAccountsRes, quoteAccountsRes] = await Promise.all([
    callSolanaRpc<{ value: number }>("getBalance", [walletAddress]),
    callSolanaRpc<ParsedTokenAccountsResult>("getTokenAccountsByOwner", [
      walletAddress,
      { mint: baseMint },
      { encoding: "jsonParsed" },
    ]),
    quoteMint === baseMint
      ? Promise.resolve(null)
      : callSolanaRpc<ParsedTokenAccountsResult>(
          "getTokenAccountsByOwner",
          [walletAddress, { mint: quoteMint }, { encoding: "jsonParsed" }],
        ),
  ]);

  const nativeSol = Number(((balanceRes?.value ?? 0) / 1_000_000_000).toFixed(6));
  const baseSpl = sumSplAccounts(baseAccountsRes, 9);
  const quoteSpl =
    quoteMint === baseMint ? baseSpl : sumSplAccounts(quoteAccountsRes, 6);

  const baseUiAmount =
    baseMint === SOLANA_MINTS.SOL ? nativeSol + baseSpl.uiAmount : baseSpl.uiAmount;
  const quoteUiAmount =
    quoteMint === SOLANA_MINTS.SOL
      ? nativeSol + quoteSpl.uiAmount
      : quoteSpl.uiAmount;

  return {
    wallet: walletAddress,
    nativeSol,
    baseBalance: {
      mint: baseMint,
      uiAmount: Number(baseUiAmount.toFixed(6)),
      decimals: baseSpl.decimals,
    },
    quoteBalance: {
      mint: quoteMint,
      uiAmount: Number(quoteUiAmount.toFixed(6)),
      decimals: quoteSpl.decimals,
    },
    fetchedAt: new Date().toISOString(),
  };
}
