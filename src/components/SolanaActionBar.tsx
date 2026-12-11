"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { clusterApiUrl, Connection } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import {
  CheckCircle2,
  ExternalLink,
  FileSignature,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import type { NormalizedPool } from "@/lib/coingecko/types";
import { isValidSolanaAddress } from "@/lib/coingecko/normalize";
import { formatUsdCompact, shortenAddress } from "@/lib/format";
import type { SimulationResult } from "@/lib/math/rebalance-sim";
import {
  getDexPoolDeepLink,
  getSolanaExplorerAddressUrl,
  getSolanaExplorerTxUrl,
  type SolanaCluster,
} from "@/lib/solana/deeplinks";
import {
  buildMemoReceiptTransaction,
  buildSimulationMemoText,
} from "@/lib/solana/memo-receipt";
import type {
  PoolTelemetryResponse,
  WalletBalanceResponse,
} from "@/lib/solana/rpc";

interface SolanaActionBarProps {
  pool: NormalizedPool | null;
  days: 7 | 14 | 30;
  pMin: number | null;
  pMax: number | null;
  simulation: SimulationResult | null;
  telemetry: PoolTelemetryResponse | null;
  telemetryLoading: boolean;
  telemetryError: string | null;
  onRefreshTelemetry: () => void;
  onApplyCapitalUsd: (usd: number) => void;
  gasIsLiveRpc: boolean;
  onResetGasToLive: () => void;
}

export function SolanaActionBar({
  pool,
  days,
  pMin,
  pMax,
  simulation,
  telemetry,
  telemetryLoading,
  telemetryError,
  onRefreshTelemetry,
  onApplyCapitalUsd,
  gasIsLiveRpc,
  onResetGasToLive,
}: SolanaActionBarProps) {
  const { publicKey, sendTransaction, connected } = useWallet();
  const { setVisible } = useWalletModal();

  const [readOnlyAddress, setReadOnlyAddress] = useState("");
  const [addressError, setAddressError] = useState<string | null>(null);
  const [balanceData, setBalanceData] = useState<WalletBalanceResponse | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(false);
  const [balanceError, setBalanceError] = useState<string | null>(null);
  const [balanceNonce, setBalanceNonce] = useState(0);

  const [receiptCluster, setReceiptCluster] = useState<SolanaCluster>("devnet");
  const [signing, setSigning] = useState(false);
  const [txSignature, setTxSignature] = useState<string | null>(null);
  const [txError, setTxError] = useState<string | null>(null);

  useEffect(() => {
    setTxSignature(null);
    setTxError(null);
  }, [receiptCluster, pool?.address]);

  const activeWalletAddress = useMemo(() => {
    if (connected && publicKey) return publicKey.toBase58();
    const trimmed = readOnlyAddress.trim();
    return isValidSolanaAddress(trimmed) ? trimmed : null;
  }, [connected, publicKey, readOnlyAddress]);

  useEffect(() => {
    if (!activeWalletAddress || !pool) {
      setBalanceData(null);
      setBalanceError(null);
      return;
    }

    const controller = new AbortController();
    setBalanceLoading(true);
    setBalanceError(null);

    const url = `/api/solana/wallet-balance?wallet=${encodeURIComponent(
      activeWalletAddress,
    )}&baseMint=${encodeURIComponent(pool.baseMint)}&quoteMint=${encodeURIComponent(
      pool.quoteMint,
    )}`;

    fetch(url, { signal: controller.signal })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body?.error || `HTTP ${res.status}`);
        return body as WalletBalanceResponse;
      })
      .then((data) => {
        setBalanceData(data);
      })
      .catch((err) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setBalanceData(null);
        setBalanceError(
          err instanceof Error ? err.message : "Failed to load wallet balances",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setBalanceLoading(false);
        }
      });

    return () => controller.abort();
  }, [activeWalletAddress, pool, balanceNonce]);

  const estimatedWalletPairUsd = useMemo(() => {
    if (!balanceData || !pool) return null;
    const basePriceUsd = pool.priceUsd;
    if (!basePriceUsd || basePriceUsd <= 0) return null;

    const quotePriceUsd =
      pool.quoteSymbol === "USDC" || pool.quoteSymbol === "USDT"
        ? 1
        : pool.priceInQuote && pool.priceInQuote > 0
          ? basePriceUsd / pool.priceInQuote
          : telemetry?.solPriceUsd ?? null;

    const baseVal = balanceData.baseBalance.uiAmount * basePriceUsd;
    const quoteVal = quotePriceUsd
      ? balanceData.quoteBalance.uiAmount * quotePriceUsd
      : 0;

    return Number((baseVal + quoteVal).toFixed(2));
  }, [balanceData, pool, telemetry]);

  const memoPreview = useMemo(() => {
    if (!pool || !simulation || pMin === null || pMax === null) return null;
    return buildSimulationMemoText({
      poolName: pool.name,
      dexName: pool.dexName,
      poolAddress: pool.address,
      days,
      pMin,
      pMax,
      simulation,
    });
  }, [pool, simulation, days, pMin, pMax]);

  const memoByteLength = useMemo(() => {
    if (!memoPreview) return 0;
    return new TextEncoder().encode(memoPreview).length;
  }, [memoPreview]);
  function handleReadOnlySubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = readOnlyAddress.trim();
    if (!trimmed) {
      setAddressError("Paste a Solana wallet address.");
      return;
    }
    if (!isValidSolanaAddress(trimmed)) {
      setAddressError("Invalid Solana Base58 wallet address.");
      return;
    }
    setAddressError(null);
    setBalanceNonce((n) => n + 1);
  }

  async function handleSignMemoReceipt() {
    if (!memoPreview) return;
    if (!connected || !publicKey) {
      setVisible(true);
      return;
    }

    setSigning(true);
    setTxError(null);
    setTxSignature(null);

    try {
      const rpcUrl =
        receiptCluster === "mainnet-beta"
          ? process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim() ||
            "https://solana-rpc.publicnode.com"
          : clusterApiUrl("devnet");
      const conn = new Connection(rpcUrl, "confirmed");
      const tx = buildMemoReceiptTransaction(publicKey, memoPreview);
      const { blockhash, lastValidBlockHeight } =
        await conn.getLatestBlockhash("confirmed");
      tx.recentBlockhash = blockhash;

      const sig = await sendTransaction(tx, conn);
      await conn.confirmTransaction(
        { signature: sig, blockhash, lastValidBlockHeight },
        "confirmed",
      );
      setTxSignature(sig);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Transaction failed or rejected";
      setTxError(msg);
    } finally {
      setSigning(false);
    }
  }

  return (
    <section
      aria-label="Solana On-Chain Integration"
      className="rounded-xl border border-terminal-border bg-terminal-panel p-4 sm:p-5"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            Solana On-Chain Verification, Wallet &amp; Execution
          </h2>
          <p className="text-xs text-terminal-muted">
            Live Solana Mainnet RPC pool verification, priority fee feed, wallet balance loader, DEX deep-links, and Memo receipt
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Card 1: On-Chain Pool & Live RPC Telemetry */}
        <div className="flex flex-col justify-between rounded-lg border border-terminal-border bg-terminal-bg p-4 text-xs">
          <div>
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-slate-100">
                <ShieldCheck className="h-4 w-4 text-signal-emerald" />
                <span>On-Chain RPC Telemetry</span>
              </div>
              <button
                type="button"
                onClick={onRefreshTelemetry}
                disabled={telemetryLoading || !pool}
                aria-label="Refresh Solana RPC telemetry"
                className="rounded border border-terminal-border bg-terminal-elevated p-1 text-terminal-muted hover:text-slate-100 disabled:opacity-40"
              >
                <RefreshCw
                  className={`h-3 w-3 ${telemetryLoading ? "animate-spin" : ""}`}
                />
              </button>
            </div>

            {telemetryLoading && (
              <div className="space-y-2 animate-pulse">
                <div className="h-4 w-3/4 rounded bg-terminal-elevated" />
                <div className="h-4 w-1/2 rounded bg-terminal-elevated" />
              </div>
            )}

            {!telemetryLoading && telemetryError && (
              <p className="font-mono text-[11px] text-signal-rose">
                {telemetryError}
              </p>
            )}

            {!telemetryLoading && !telemetryError && telemetry && (
              <div className="space-y-2 font-mono text-[11px] tabular-nums">
                <div className="flex items-center justify-between">
                  <span className="text-terminal-muted">Program Owner</span>
                  {telemetry.verifiedOnChain ? (
                    <span className="inline-flex items-center gap-1 rounded border border-signal-emerald/40 bg-signal-emerald/10 px-1.5 py-0.5 text-[10px] text-signal-emerald">
                      <CheckCircle2 className="h-3 w-3" />
                      {telemetry.matchedProtocolName}
                    </span>
                  ) : (
                    <span className="text-signal-amber">Unrecognized</span>
                  )}
                </div>

                <div className="flex justify-between">
                  <span className="text-terminal-muted">Base Mint Decimals</span>
                  <span className="text-slate-100">
                    {telemetry.baseMintDecimals ?? "—"}
                  </span>
                </div>

                {(telemetry.mintAuthorityActive !== null ||
                  telemetry.freezeAuthorityActive !== null) && (
                  <div className="flex justify-between">
                    <span className="text-terminal-muted">Mint / Freeze Auth</span>
                    <span className="text-slate-100">
                      <span
                        className={
                          telemetry.mintAuthorityActive
                            ? "text-signal-amber"
                            : "text-signal-emerald"
                        }
                      >
                        {telemetry.mintAuthorityActive === null
                          ? "—"
                          : telemetry.mintAuthorityActive
                            ? "Active"
                            : "Revoked"}
                      </span>
                      {" / "}
                      <span
                        className={
                          telemetry.freezeAuthorityActive
                            ? "text-signal-amber"
                            : "text-signal-emerald"
                        }
                      >
                        {telemetry.freezeAuthorityActive === null
                          ? "—"
                          : telemetry.freezeAuthorityActive
                            ? "Active"
                            : "Revoked"}
                      </span>
                    </span>
                  </div>
                )}

                <div className="flex justify-between">
                  <span className="text-terminal-muted">Priority Fee (p75)</span>
                  <span className="text-slate-100">
                    {telemetry.priorityFeeMicroLamportsP75.toLocaleString()} µLamports
                  </span>
                </div>

                <div className="flex justify-between">
                  <span className="text-terminal-muted">Est. Rebalance Gas</span>
                  <span className="text-signal-sky">
                    {telemetry.estimatedRebalanceFeeUsd !== null
                      ? `$${telemetry.estimatedRebalanceFeeUsd.toFixed(4)}`
                      : `${telemetry.estimatedRebalanceFeeSol.toFixed(6)} SOL`}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-terminal-border/70 pt-2.5 font-mono text-[10px] text-terminal-muted">
            <span>
              Simulator Gas:{" "}
              <strong className="text-slate-200">
                {gasIsLiveRpc ? "Live RPC Auto" : "Manual Override"}
              </strong>
            </span>
            {!gasIsLiveRpc && telemetry?.estimatedRebalanceFeeUsd != null && (
              <button
                type="button"
                onClick={onResetGasToLive}
                className="text-signal-sky hover:underline"
              >
                Use Live RPC
              </button>
            )}
          </div>
        </div>

        {/* Card 2: Wallet Balance -> Capital */}
        <div className="flex flex-col justify-between rounded-lg border border-terminal-border bg-terminal-bg p-4 text-xs">
          <div>
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-slate-100">
                <Wallet className="h-4 w-4 text-signal-sky" />
                <span>Wallet Capital Loader</span>
              </div>
              {connected && publicKey && (
                <span className="rounded border border-signal-emerald/40 bg-signal-emerald/10 px-1.5 py-0.5 font-mono text-[10px] text-signal-emerald">
                  {shortenAddress(publicKey.toBase58())}
                </span>
              )}
            </div>

            {!connected && (
              <form onSubmit={handleReadOnlySubmit} className="mb-3">
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={readOnlyAddress}
                    onChange={(e) => {
                      setReadOnlyAddress(e.target.value);
                      if (addressError) setAddressError(null);
                    }}
                    placeholder="Or paste Solana wallet (read-only)..."
                    aria-label="Read-only Solana wallet address"
                    className="w-full rounded border border-terminal-border bg-terminal-panel px-2.5 py-1.5 font-mono text-[11px] text-slate-100 placeholder:text-terminal-muted/70 focus:border-signal-sky/60 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="shrink-0 rounded border border-terminal-border bg-terminal-elevated px-2.5 py-1.5 font-mono text-[11px] text-slate-200 hover:border-slate-500"
                  >
                    Load
                  </button>
                </div>
                {addressError && (
                  <p className="mt-1 font-mono text-[10px] text-signal-rose">
                    {addressError}
                  </p>
                )}
              </form>
            )}

            {!activeWalletAddress && (
              <p className="text-[11px] text-terminal-muted">
                Connect Phantom/Solflare/Backpack or paste any Solana address to load real token balances into the simulator.
              </p>
            )}

            {activeWalletAddress && balanceLoading && (
              <div className="space-y-1.5 font-mono text-[11px] text-terminal-muted">
                Loading Mainnet balances...
              </div>
            )}

            {activeWalletAddress && !balanceLoading && balanceError && (
              <p className="font-mono text-[11px] text-signal-rose">
                {balanceError}
              </p>
            )}

            {activeWalletAddress && !balanceLoading && balanceData && pool && (
              <div className="space-y-1.5 font-mono text-[11px] tabular-nums">
                <div className="flex justify-between">
                  <span className="text-terminal-muted">Native SOL</span>
                  <span className="text-slate-100">{balanceData.nativeSol} SOL</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-terminal-muted">{pool.baseSymbol} Balance</span>
                  <span className="text-slate-100">
                    {balanceData.baseBalance.uiAmount} {pool.baseSymbol}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-terminal-muted">{pool.quoteSymbol} Balance</span>
                  <span className="text-slate-100">
                    {balanceData.quoteBalance.uiAmount} {pool.quoteSymbol}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-terminal-border/70 pt-2.5">
            <span className="font-mono text-[11px] text-terminal-muted tabular-nums">
              Pair Value:{" "}
              <strong className="text-slate-100">
                {estimatedWalletPairUsd !== null
                  ? formatUsdCompact(estimatedWalletPairUsd)
                  : "—"}
              </strong>
            </span>
            <button
              type="button"
              disabled={!estimatedWalletPairUsd || estimatedWalletPairUsd < 1}
              onClick={() => {
                if (estimatedWalletPairUsd && estimatedWalletPairUsd >= 1) {
                  onApplyCapitalUsd(Math.round(estimatedWalletPairUsd));
                }
              }}
              className="rounded border border-signal-sky/50 bg-signal-sky/10 px-2.5 py-1 font-mono text-[11px] text-signal-sky transition hover:bg-signal-sky/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Use as Capital
            </button>
          </div>
        </div>

        {/* Card 3: DEX Deep-Link & Sign Memo Receipt */}
        <div className="flex flex-col justify-between rounded-lg border border-terminal-border bg-terminal-bg p-4 text-xs">
          <div>
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-slate-100">
                <FileSignature className="h-4 w-4 text-signal-amber" />
                <span>DEX Execution &amp; Memo Receipt</span>
              </div>

              <div className="flex rounded border border-terminal-border bg-terminal-panel p-0.5 font-mono text-[10px]">
                {(["devnet", "mainnet-beta"] as const).map((cluster) => (
                  <button
                    key={cluster}
                    type="button"
                    onClick={() => setReceiptCluster(cluster)}
                    className={`rounded px-1.5 py-0.5 ${
                      receiptCluster === cluster
                        ? "bg-terminal-elevated text-slate-100"
                        : "text-terminal-muted"
                    }`}
                  >
                    {cluster === "devnet" ? "Devnet" : "Mainnet"}
                  </button>
                ))}
              </div>
            </div>

            {pool && (
              <div className="mb-3 flex flex-wrap gap-2">
                <a
                  href={getDexPoolDeepLink(pool.dexId, pool.address)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded border border-signal-emerald/40 bg-signal-emerald/10 px-2.5 py-1.5 font-mono text-[11px] text-signal-emerald hover:bg-signal-emerald/20"
                >
                  <span>Open on {pool.dexName.split(" ")[0]}</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href={getSolanaExplorerAddressUrl(pool.address, "mainnet-beta")}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded border border-terminal-border bg-terminal-elevated px-2.5 py-1.5 font-mono text-[11px] text-slate-200 hover:border-slate-500"
                >
                  <span>Pool Explorer</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            )}

            {memoPreview && (
              <div className="rounded border border-terminal-border bg-terminal-panel p-2 font-mono text-[10px] text-terminal-muted">
                <div className="mb-0.5 uppercase text-[9px] tracking-wider text-slate-400">
                  Memo v2 Payload ({memoByteLength} bytes)
                </div>
                <div className="break-all text-slate-300">{memoPreview}</div>
              </div>
            )}
          </div>

          <div className="mt-3 space-y-2 border-t border-terminal-border/70 pt-2.5">
            <button
              type="button"
              disabled={!memoPreview || signing}
              onClick={handleSignMemoReceipt}
              className="flex w-full items-center justify-center gap-1.5 rounded-md border border-signal-amber/50 bg-signal-amber/15 px-3 py-1.5 font-mono text-xs font-medium text-amber-200 transition hover:bg-signal-amber/25 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <FileSignature className="h-3.5 w-3.5" />
              <span>
                {signing
                  ? "Signing Receipt..."
                  : connected
                    ? `Sign Receipt on ${receiptCluster === "devnet" ? "Devnet" : "Mainnet"}`
                    : "Connect Wallet to Sign Receipt"}
              </span>
            </button>

            {txSignature && (
              <a
                href={getSolanaExplorerTxUrl(txSignature, receiptCluster)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between rounded border border-signal-emerald/40 bg-signal-emerald/10 px-2.5 py-1.5 font-mono text-[11px] text-signal-emerald hover:bg-signal-emerald/20"
              >
                <span>Anchored: {shortenAddress(txSignature, 6, 6)}</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}

            {txError && (
              <div className="font-mono text-[10px] text-signal-rose">
                {txError}
                {receiptCluster === "devnet" && (
                  <span className="block text-terminal-muted">
                    Need Devnet SOL?{" "}
                    <a
                      href="https://faucet.solana.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-signal-sky underline"
                    >
                      faucet.solana.com
                    </a>
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
