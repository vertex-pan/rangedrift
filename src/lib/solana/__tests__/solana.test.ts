import { Buffer } from "node:buffer";
import { describe, expect, it } from "vitest";
import { PublicKey } from "@solana/web3.js";
import { SOLANA_MINTS } from "@/lib/constants";
import type { OhlcvCandle } from "@/lib/coingecko/types";
import { runRebalanceSimulation } from "@/lib/math/rebalance-sim";
import {
  getDexPoolDeepLink,
  getSolanaExplorerAddressUrl,
  getSolanaExplorerTxUrl,
} from "@/lib/solana/deeplinks";
import {
  buildMemoReceiptTransaction,
  buildSimulationMemoText,
  MEMO_PROGRAM_ID,
} from "@/lib/solana/memo-receipt";
import {
  computeRebalanceFeeEstimate,
  decodeOnChainPoolFeeBps,
  decodeRaydiumAmmConfigFeeBps,
  matchClmmProgramOwner,
  METEORA_DLMM_PROGRAM_ID,
  ORCA_WHIRLPOOL_PROGRAM_ID,
  sanitizeRpcErrorMessage,
} from "@/lib/solana/rpc";

describe("Solana integration helpers", () => {
  it("matches official CLMM/DLMM program owners and rejects unknown programs", () => {
    expect(
      matchClmmProgramOwner("CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK"),
    ).toEqual({
      verified: true,
      dexId: "raydium",
      protocolName: "Raydium CLMM",
    });

    expect(
      matchClmmProgramOwner("whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc"),
    ).toEqual({
      verified: true,
      dexId: "orca",
      protocolName: "Orca Whirlpools",
    });

    expect(
      matchClmmProgramOwner("LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo"),
    ).toEqual({
      verified: true,
      dexId: "meteora",
      protocolName: "Meteora DLMM",
    });

    expect(matchClmmProgramOwner("11111111111111111111111111111111")).toEqual({
      verified: false,
      dexId: null,
      protocolName: null,
    });
  });

  it("computes p75 priority fee and USD rebalance gas estimate accurately", () => {
    // Sorted: [0, 1000, 2000, 10000] -> index floor(4*0.75)=3 => 10_000 microLamports/CU
    // Priority lamports = ceil(10_000 * 350_000 / 1_000_000) = 3_500
    // Total lamports = 10_000 base + 3_500 = 13_500 = 0.0000135 SOL
    // At $200/SOL => $0.0027
    const est = computeRebalanceFeeEstimate([10_000, 0, 2_000, 1_000], 200);
    expect(est.priorityFeeMicroLamportsP75).toBe(10_000);
    expect(est.estimatedRebalanceLamports).toBe(13_500);
    expect(est.estimatedRebalanceFeeSol).toBeCloseTo(0.0000135, 10);
    expect(est.estimatedRebalanceFeeUsd).toBeCloseTo(0.0027, 6);

    const noSolPrice = computeRebalanceFeeEstimate([], null);
    expect(noSolPrice.estimatedRebalanceFeeUsd).toBeNull();
    expect(noSolPrice.estimatedRebalanceFeeSol).toBeGreaterThan(0);
  });

  it("builds valid DEX pool deep-links and Solana Explorer URLs", () => {
    const pool = "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE";
    expect(getDexPoolDeepLink("raydium", pool)).toContain("raydium.io/clmm");
    expect(getDexPoolDeepLink("orca", pool)).toContain("orca.so/pools/");
    expect(getDexPoolDeepLink("meteora", pool)).toContain("meteora.ag/dlmm/");
    expect(getSolanaExplorerAddressUrl(pool, "mainnet-beta")).toBe(
      `https://explorer.solana.com/address/${pool}`,
    );
    expect(getSolanaExplorerTxUrl("sig123", "devnet")).toBe(
      "https://explorer.solana.com/tx/sig123?cluster=devnet",
    );
  });

  it("builds compact deterministic Memo Receipt payload & transaction instruction", () => {
    const candles: OhlcvCandle[] = [
      { ts: 1_700_000_000, open: 100, high: 102, low: 98, close: 100, volume: 50_000 },
      { ts: 1_700_003_600, open: 100, high: 101, low: 92, close: 93, volume: 50_000 },
      { ts: 1_700_007_200, open: 93, high: 94, low: 91, close: 92, volume: 50_000 },
      { ts: 1_700_010_800, open: 92, high: 101, low: 92, close: 100, volume: 50_000 },
    ];
    const sim = runRebalanceSimulation({
      candles,
      capitalUsd: 1000,
      pMin: 95,
      pMax: 105,
      poolTvlUsd: 1_000_000,
      feeTierBps: 25,
    });

    const text = buildSimulationMemoText({
      poolName: "SOL / USDC",
      dexName: "Orca Whirlpools",
      poolAddress: "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE",
      days: 7,
      pMin: 95,
      pMax: 105,
      simulation: sim,
    });

    expect(Buffer.byteLength(text, "utf8")).toBeLessThanOrEqual(240);
    expect(text).toContain("RangeDrift|Orca");
    expect(text).toContain("SOL / USDC");

    const payer = new PublicKey(SOLANA_MINTS.SOL);
    const tx = buildMemoReceiptTransaction(payer, text);
    expect(tx.instructions).toHaveLength(1);
    expect(tx.instructions[0].programId.toBase58()).toBe(MEMO_PROGRAM_ID);

    // Multi-byte UTF-8 emoji pool name stays strictly <= 230 UTF-8 bytes
    const emojiText = buildSimulationMemoText({
      poolName: "🚀🔥💎".repeat(40),
      dexName: "Orca Whirlpools",
      poolAddress: "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE",
      days: 30,
      pMin: 95,
      pMax: 105,
      simulation: sim,
    });
    expect(Buffer.byteLength(emojiText, "utf8")).toBeLessThanOrEqual(230);
  });

  it("sanitizes RPC URLs and API keys from Solana error messages", () => {
    const raw =
      "fetch failed https://mainnet.helius-rpc.com/?api-key=secret123456 token=abcdef";
    const clean = sanitizeRpcErrorMessage(raw);
    expect(clean).not.toContain("secret123456");
    expect(clean).not.toContain("helius-rpc.com");
    expect(clean).not.toContain("abcdef");
    expect(clean).toContain("[RPC_URL]");
  });

  it("decodes exact on-chain fee tiers for Orca Whirlpools, Meteora DLMM, and Raydium CLMM", () => {
    const orcaBuf = Buffer.alloc(64);
    orcaBuf.writeUInt16LE(400, 45); // 400 hundredths of bps = 4 bps (0.04%)
    expect(decodeOnChainPoolFeeBps(ORCA_WHIRLPOOL_PROGRAM_ID, orcaBuf)).toBe(4);

    const meteoraBuf = Buffer.alloc(96);
    meteoraBuf.writeUInt16LE(10_000, 8); // baseFactor = 10000
    meteoraBuf.writeUInt16LE(4, 80); // binStep = 4 => 4 bps
    expect(decodeOnChainPoolFeeBps(METEORA_DLMM_PROGRAM_ID, meteoraBuf)).toBe(4);

    const rayCfgBuf = Buffer.alloc(64);
    rayCfgBuf.writeUInt32LE(2500, 47); // 2500 hundredths of bps = 25 bps (0.25%)
    expect(decodeRaydiumAmmConfigFeeBps(rayCfgBuf)).toBe(25);
  });
});
