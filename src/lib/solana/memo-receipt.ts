import { Buffer } from "buffer";
import {
  PublicKey,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import type { SimulationResult } from "@/lib/math/rebalance-sim";

export const MEMO_PROGRAM_ID = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";

export interface MemoReceiptInput {
  poolName: string;
  dexName: string;
  poolAddress: string;
  days: 7 | 14 | 30;
  pMin: number;
  pMax: number;
  simulation: SimulationResult;
}

function compactNum(n: number): string {
  if (!Number.isFinite(n)) return "0";
  if (Math.abs(n) >= 100) return n.toFixed(1);
  if (Math.abs(n) >= 1) return n.toFixed(3);
  return n.toPrecision(4);
}

export function buildSimulationMemoText(input: MemoReceiptInput): string {
  const { activeRebalance, lazyHold, hodl } = input.simulation.strategies;
  const shortPool = `${input.poolAddress.slice(0, 6)}..${input.poolAddress.slice(-4)}`;
  const trap = input.simulation.rebalanceTrapDetected ? "TRAP" : "OK";

  const full = [
    `RangeDrift|${input.dexName.split(" ")[0]}`,
    `${input.poolName}(${shortPool})`,
    `${input.days}D`,
    `R[${compactNum(input.pMin)},${compactNum(input.pMax)}]`,
    `Act:$${activeRebalance.finalValueUsd.toFixed(1)}`,
    `Lazy:$${lazyHold.finalValueUsd.toFixed(1)}`,
    `HODL:$${hodl.finalValueUsd.toFixed(1)}`,
    `Reb:${activeRebalance.rebalanceCount}`,
    trap,
  ].join("|");

  // Keep memo strictly <= 230 UTF-8 bytes without splitting multi-byte characters
  let out = "";
  let bytes = 0;
  for (const ch of full) {
    const chBytes = Buffer.byteLength(ch, "utf8");
    if (bytes + chBytes > 230) break;
    out += ch;
    bytes += chBytes;
  }
  return out;
}

export function buildMemoReceiptTransaction(
  payer: PublicKey,
  memoText: string,
): Transaction {
  const memoProgram = new PublicKey(MEMO_PROGRAM_ID);
  const instruction = new TransactionInstruction({
    programId: memoProgram,
    keys: [{ pubkey: payer, isSigner: true, isWritable: true }],
    data: Buffer.from(memoText, "utf8"),
  });

  const tx = new Transaction().add(instruction);
  tx.feePayer = payer;
  return tx;
}
