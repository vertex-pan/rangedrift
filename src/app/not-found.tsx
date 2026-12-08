import Link from "next/link";
import { Activity } from "lucide-react";

export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-terminal-bg px-4 text-slate-100">
      <div className="w-full max-w-md rounded-xl border border-terminal-border bg-terminal-panel p-6 text-center">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-signal-emerald/30 bg-signal-emerald/10 text-signal-emerald">
          <Activity className="h-5 w-5" />
        </div>
        <p className="font-mono text-xs uppercase tracking-wider text-terminal-muted">
          404 · Route Not Found
        </p>
        <h1 className="mt-1 text-lg font-semibold text-slate-100">
          RangeDrift Terminal Page Not Found
        </h1>
        <p className="mt-1.5 text-xs text-terminal-muted">
          The requested path does not exist in this RangeDrift workspace.
        </p>
        <div className="mt-5">
          <Link
            href="/"
            className="inline-flex items-center rounded-md border border-signal-emerald/50 bg-signal-emerald/15 px-4 py-2 font-mono text-xs font-medium text-signal-emerald hover:bg-signal-emerald/25"
          >
            Return to RangeDrift
          </Link>
        </div>
      </div>
    </div>
  );
}
