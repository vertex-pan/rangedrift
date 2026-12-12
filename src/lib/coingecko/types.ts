import type { DexId } from "@/lib/constants";

export type DataMode = "pro" | "demo" | "public";
export type FeeTierSource = "onchain" | "api" | "protocol_default";
export type AuthorityStatus = "disabled" | "enabled" | "unknown";
export type RiskLevel = "low" | "moderate" | "elevated" | "partial" | "unknown";

export interface ResponseMeta {
  mode: DataMode;
  sourceEndpoints: string[];
  fetchedAt: string;
  cached: boolean;
  stale: boolean;
}

export interface NormalizedPool {
  address: string;
  name: string;
  dexId: DexId;
  dexRawId: string;
  dexName: string;
  baseMint: string;
  quoteMint: string;
  baseSymbol: string;
  quoteSymbol: string;
  priceUsd: number | null;
  priceInQuote: number | null;
  tvlUsd: number;
  volume24hUsd: number;
  estDailyFeeToTvlPct: number | null;
  apiFeeTierBps: number | null;
  effectiveFeeTierBps: number;
  feeTierSource: FeeTierSource;
  poolCreatedAt: string | null;
  txns24h: {
    buys: number;
    sells: number;
  } | null;
  lowLiquidity: boolean;
  isInverted?: boolean;
}

export interface OhlcvCandle {
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface TokenRiskSummary {
  mint: string;
  name: string | null;
  symbol: string | null;
  gtScore: number | null;
  mintAuthority: AuthorityStatus;
  freezeAuthority: AuthorityStatus;
  top10HolderPct: number | null;
  topHoldersAvailable: boolean;
  poolAgeDays: number | null;
  flags: string[];
  riskLevel: RiskLevel;
}

export interface PoolsApiResponse {
  query: string;
  pairId: string | null;
  pools: NormalizedPool[];
  meta: ResponseMeta;
}

export interface OhlcvApiResponse {
  poolAddress: string;
  days: 7 | 14 | 30;
  candles: OhlcvCandle[];
  meta: ResponseMeta;
}

export interface TokenRiskApiResponse {
  risk: TokenRiskSummary;
  meta: ResponseMeta;
}

export interface HealthApiResponse {
  status: "ok";
  coingecko: {
    mode: DataMode;
    proKeyConfigured: boolean;
    demoKeyConfigured: boolean;
    baseUrl: string;
  };
  solana: {
    network: string;
    rpcConfigured: boolean;
  };
  timestamp: string;
}

export interface ApiErrorResponse {
  error: string;
  status: number;
  retryAfterSeconds?: number;
}

export interface RawPoolAttributes {
  address?: string;
  name?: string;
  base_token_price_usd?: string | null;
  quote_token_price_usd?: string | null;
  base_token_price_quote_token?: string | null;
  reserve_in_usd?: string | null;
  pool_created_at?: string | null;
  fee_tier?: number | string | null;
  fee_percentage?: number | string | null;
  pool_fee_percentage?: number | string | null;
  volume_usd?: {
    h24?: string | null;
  } | null;
  transactions?: {
    h24?: {
      buys?: number;
      sells?: number;
    };
  } | null;
}

export interface RawPoolItem {
  id?: string;
  type?: string;
  attributes?: RawPoolAttributes;
  relationships?: {
    base_token?: { data?: { id?: string } };
    quote_token?: { data?: { id?: string } };
    dex?: { data?: { id?: string } };
  };
}

export interface RawPoolListResponse {
  data?: RawPoolItem[];
}

export interface RawSinglePoolResponse {
  data?: RawPoolItem;
}

export interface RawOhlcvResponse {
  data?: {
    attributes?: {
      ohlcv_list?: unknown;
    };
  };
}

export interface RawTokenInfoResponse {
  data?: {
    attributes?: {
      address?: string;
      name?: string | null;
      symbol?: string | null;
      gt_score?: number | null;
      mint_authority?: unknown;
      freeze_authority?: unknown;
      holders?: {
        top_10_percentage?: number | string | null;
      } | null;
    };
  };
}

export interface RawTopHoldersResponse {
  data?: {
    attributes?: {
      holders?: Array<{
        percentage?: number | string | null;
      }>;
    };
  };
}
