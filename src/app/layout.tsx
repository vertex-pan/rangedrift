import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { SolanaWalletProvider } from "@/components/SolanaWalletProvider";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
});

export const metadata: Metadata = {
  title: "RangeDrift — Solana CLMM LP Planner & Rebalance Trap Simulator",
  description:
    "Compare Raydium CLMM, Orca Whirlpools, and Meteora DLMM pools on Solana and stress-test Active Rebalance vs Lazy Hold vs HODL using real CoinGecko OHLCV data.",
  keywords: [
    "Solana",
    "CLMM",
    "DLMM",
    "Raydium",
    "Orca",
    "Meteora",
    "LP Simulator",
    "CoinGecko API",
  ],
  openGraph: {
    title: "RangeDrift — Solana CLMM LP Planner & Rebalance Trap Simulator",
    description:
      "Test whether active LP rebalancing beats Lazy Hold or HODL using real CoinGecko OHLCV candles and Solana RPC telemetry.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "RangeDrift — Solana CLMM LP Planner & Rebalance Trap Simulator",
    description:
      "Compare Raydium, Orca, and Meteora pools on Solana and simulate The Rebalance Trap with real CoinGecko OHLCV data.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`dark ${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen bg-terminal-bg font-sans text-slate-100 antialiased selection:bg-signal-emerald/30 selection:text-emerald-200">
        <SolanaWalletProvider>{children}</SolanaWalletProvider>
      </body>
    </html>
  );
}
