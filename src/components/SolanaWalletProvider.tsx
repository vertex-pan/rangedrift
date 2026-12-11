"use client";

import { useMemo } from "react";
import { clusterApiUrl } from "@solana/web3.js";
import {
  ConnectionProvider,
  WalletProvider,
} from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import "@solana/wallet-adapter-react-ui/styles.css";

export function SolanaWalletProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const endpoint = useMemo(() => {
    const customRpc = process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim();
    if (customRpc) return customRpc;
    const net =
      process.env.NEXT_PUBLIC_SOLANA_NETWORK === "devnet"
        ? "devnet"
        : "mainnet-beta";
    return net === "mainnet-beta"
      ? "https://solana-rpc.publicnode.com"
      : clusterApiUrl("devnet");
  }, []);

  // Wallet Standard auto-detects Phantom, Solflare, Backpack, OKX, etc.
  const wallets = useMemo(() => [], []);

  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
