"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Search, X } from "lucide-react";
import { CURATED_PAIRS } from "@/lib/constants";

const BASE58_ADDRESS_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

interface PairSelectorProps {
  activePairId: string | null;
  customQuery: string;
  loading: boolean;
  onSelectPair: (pairId: string) => void;
  onSubmitCustomQuery: (query: string) => void;
  onClearCustomQuery: () => void;
}

export function PairSelector({
  activePairId,
  customQuery,
  loading,
  onSelectPair,
  onSubmitCustomQuery,
  onClearCustomQuery,
}: PairSelectorProps) {
  const [inputValue, setInputValue] = useState(customQuery);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    setInputValue(customQuery);
    setValidationError(null);
  }, [customQuery]);

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = inputValue.trim();
    if (!trimmed) {
      setValidationError("Enter a Solana token mint or pool address.");
      return;
    }
    if (!BASE58_ADDRESS_REGEX.test(trimmed)) {
      setValidationError(
        "Invalid Solana address format (expected 32–44 Base58 characters).",
      );
      return;
    }
    setValidationError(null);
    onSubmitCustomQuery(trimmed);
  }

  function handleClear() {
    setInputValue("");
    setValidationError(null);
    onClearCustomQuery();
  }

  return (
    <section
      aria-label="Pair Selector"
      className="rounded-xl border border-terminal-border bg-terminal-panel p-4"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 font-mono text-[11px] uppercase tracking-wider text-terminal-muted">
            Curated Pairs
          </span>
          {CURATED_PAIRS.map((pair) => {
            const isActive = activePairId === pair.id && !customQuery;
            return (
              <button
                key={pair.id}
                type="button"
                disabled={loading && isActive}
                onClick={() => {
                  setValidationError(null);
                  onSelectPair(pair.id);
                }}
                aria-pressed={isActive}
                className={`rounded-md border px-3 py-1.5 font-mono text-xs transition ${
                  isActive
                    ? "border-signal-emerald/60 bg-signal-emerald/15 text-signal-emerald shadow-sm"
                    : "border-terminal-border bg-terminal-elevated text-slate-300 hover:border-slate-500 hover:text-slate-100"
                }`}
              >
                {pair.label}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSubmit} className="w-full lg:max-w-md">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-terminal-muted" />
              <input
                type="text"
                value={inputValue}
                onChange={(e) => {
                  setInputValue(e.target.value);
                  if (validationError) setValidationError(null);
                }}
                aria-label="Custom Solana mint or pool address"
                placeholder="Paste Solana token mint or pool address..."
                className="w-full rounded-md border border-terminal-border bg-terminal-bg py-1.5 pl-8 pr-8 font-mono text-xs text-slate-100 placeholder:text-terminal-muted/70 focus:border-signal-emerald/60 focus:outline-none"
              />
              {inputValue.length > 0 && (
                <button
                  type="button"
                  onClick={handleClear}
                  aria-label="Clear custom address"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-terminal-muted hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="shrink-0 rounded-md border border-signal-emerald/50 bg-signal-emerald/15 px-3 py-1.5 font-mono text-xs font-medium text-signal-emerald transition hover:bg-signal-emerald/25 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Analyze
            </button>
          </div>

          {validationError && (
            <p className="mt-1.5 font-mono text-[11px] text-signal-rose">
              {validationError}
            </p>
          )}
        </form>
      </div>
    </section>
  );
}
