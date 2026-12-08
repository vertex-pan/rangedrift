export type DexId = "raydium" | "orca" | "meteora";

export interface CuratedPair {
  id: string;
  label: string;
  baseSymbol: string;
  quoteSymbol: string;
  baseMint: string;
  quoteMint: string;
}

export interface SupportedDex {
  id: DexId;
  name: string;
  model: string;
}

export const SOLANA_MINTS = {
  SOL: "So11111111111111111111111111111111111111112",
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  JUP: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  BONK: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  RAY: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
  JLP: "27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4",
} as const;

export const CURATED_PAIRS: readonly CuratedPair[] = [
  {
    id: "sol-usdc",
    label: "SOL/USDC",
    baseSymbol: "SOL",
    quoteSymbol: "USDC",
    baseMint: SOLANA_MINTS.SOL,
    quoteMint: SOLANA_MINTS.USDC,
  },
  {
    id: "jup-sol",
    label: "JUP/SOL",
    baseSymbol: "JUP",
    quoteSymbol: "SOL",
    baseMint: SOLANA_MINTS.JUP,
    quoteMint: SOLANA_MINTS.SOL,
  },
  {
    id: "bonk-sol",
    label: "BONK/SOL",
    baseSymbol: "BONK",
    quoteSymbol: "SOL",
    baseMint: SOLANA_MINTS.BONK,
    quoteMint: SOLANA_MINTS.SOL,
  },
  {
    id: "ray-sol",
    label: "RAY/SOL",
    baseSymbol: "RAY",
    quoteSymbol: "SOL",
    baseMint: SOLANA_MINTS.RAY,
    quoteMint: SOLANA_MINTS.SOL,
  },
  {
    id: "jlp-usdc",
    label: "JLP/USDC",
    baseSymbol: "JLP",
    quoteSymbol: "USDC",
    baseMint: SOLANA_MINTS.JLP,
    quoteMint: SOLANA_MINTS.USDC,
  },
] as const;

export const SUPPORTED_DEXES: readonly SupportedDex[] = [
  { id: "raydium", name: "Raydium CLMM", model: "Concentrated Liquidity" },
  { id: "orca", name: "Orca Whirlpools", model: "Concentrated Liquidity" },
  { id: "meteora", name: "Meteora DLMM", model: "Dynamic Liquidity Market Maker" },
] as const;

export const DEX_ID_MAP: Readonly<Record<string, DexId>> = {
  "raydium-clmm": "raydium",
  orca: "orca",
  meteora: "meteora",
  "meteora-dlmm-pro": "meteora",
};

export const DEX_DISPLAY_NAME: Readonly<Record<DexId, string>> = {
  raydium: "Raydium CLMM",
  orca: "Orca Whirlpools",
  meteora: "Meteora DLMM",
};

export const PROTOCOL_DEFAULT_FEE_BPS: Readonly<Record<DexId, number>> = {
  raydium: 25,
  orca: 30,
  meteora: 20,
};

export const CURATED_MIN_TVL_USD = 10_000;
export const MAX_POOLS_PER_DEX = 2;

export const CACHE_TTL_MS = {
  pools: 60_000,
  ohlcv: 300_000,
  tokenRisk: 600_000,
} as const;

export const COINGECKO_ATTRIBUTION_URL =
  "https://www.coingecko.com/en/api?utm_source=rangedrift&utm_medium=referral";
