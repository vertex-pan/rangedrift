import { Suspense } from "react";
import { RangeDriftWorkspace } from "@/components/RangeDriftWorkspace";

function WorkspaceFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-terminal-bg font-mono text-xs text-terminal-muted">
      Loading RangeDrift terminal...
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<WorkspaceFallback />}>
      <RangeDriftWorkspace />
    </Suspense>
  );
}
