import { describe, expect, it } from "vitest";
import { CURATED_PAIRS, SUPPORTED_DEXES } from "@/lib/constants";

describe("Stage 1 foundation constants", () => {
  it("defines all 5 curated Solana LP pairs", () => {
    expect(CURATED_PAIRS).toHaveLength(5);
    expect(CURATED_PAIRS.map((p) => p.label)).toEqual([
      "SOL/USDC",
      "JUP/SOL",
      "BONK/SOL",
      "RAY/SOL",
      "JLP/USDC",
    ]);
  });

  it("defines all 3 supported concentrated-liquidity DEX protocols", () => {
    expect(SUPPORTED_DEXES).toHaveLength(3);
    expect(SUPPORTED_DEXES.map((d) => d.id)).toEqual([
      "raydium",
      "orca",
      "meteora",
    ]);
  });
});
