import { ExternalLink } from "lucide-react";
import { COINGECKO_ATTRIBUTION_URL } from "@/lib/constants";

export function CoinGeckoFooter() {
  return (
    <footer className="border-t border-terminal-border bg-terminal-panel/70">
      <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-3 px-4 py-4 text-xs text-terminal-muted sm:flex-row sm:items-center sm:px-6">
        <div className="flex flex-wrap items-center gap-3">
          <a
            href={COINGECKO_ATTRIBUTION_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-md border border-signal-emerald/35 bg-signal-emerald/10 px-2.5 py-1 font-mono text-[11px] font-medium text-emerald-200 transition hover:bg-signal-emerald/20"
          >
            <span className="h-2 w-2 rounded-full bg-signal-emerald" />
            <span>Powered by CoinGecko API</span>
            <ExternalLink className="h-3 w-3" />
          </a>

          <span className="text-[11px] text-terminal-muted">
            RangeDrift · Solana CLMM LP Planner &amp; Rebalance Trap Simulator
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          <a
            href="https://brand.coingecko.com/resources/attribution-guide"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-slate-200"
          >
            Attribution
          </a>
          <span className="text-terminal-border">·</span>
          <span>
            Historical simulation only — not financial advice. Verify on-chain before deploying capital.
          </span>
        </div>
      </div>
    </footer>
  );
}
