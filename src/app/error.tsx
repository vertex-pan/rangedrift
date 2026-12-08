"use client";

import Link from "next/link";
import { AlertTriangle, RotateCcw } from "lucide-react";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-terminal-bg px-4 text-slate-100">
      <div className="w-full max-w-md rounded-xl border border-signal-rose/40 bg-terminal-panel p-6 text-center shadow-xl">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-signal-rose/40 bg-signal-rose/10 text-signal-rose">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <h2 className="text-base font-semibold text-slate-100">
          Something went wrong while rendering RangeDrift
        </h2>
        <p className="mt-1.5 text-xs text-terminal-muted">
          An unexpected client error occurred. Retry loading the workspace or return to the terminal home.
        </p>

        <div className="mt-5 flex items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={reset}
            className="inline-flex items-center gap-1.5 rounded-md border border-signal-emerald/50 bg-signal-emerald/15 px-3 py-1.5 font-mono text-xs text-signal-emerald hover:bg-signal-emerald/25"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Try Again</span>
          </button>
          <Link
            href="/"
            className="rounded-md border border-terminal-border bg-terminal-elevated px-3 py-1.5 font-mono text-xs text-slate-200 hover:border-slate-500"
          >
            Return to Terminal
          </Link>
        </div>
      </div>
    </div>
  );
}
