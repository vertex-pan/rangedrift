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
