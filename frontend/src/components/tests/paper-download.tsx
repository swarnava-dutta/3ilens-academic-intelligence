"use client";

import { Download } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { downloadPaper } from "@/lib/attempts-api";

export function PaperDownload({ testId, label = "Paper (PDF)" }: { testId: number; label?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  async function download() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try { await downloadPaper(testId); } catch (err) { setError(errorMessage(err)); }
    finally { pending.current = false; setBusy(false); }
  }
  return (
    <div className="relative z-10 min-w-0 max-w-full">
      <Button variant="quiet" size="sm" icon={Download} title={label} className="min-w-0 max-w-full" busy={busy} onClick={() => void download()}>{label}</Button>
      {error ? <div role="alert" className="max-w-reading text-dense text-danger [overflow-wrap:anywhere]"><p>{error}</p><Button variant="quiet" size="sm" busy={busy} onClick={() => void download()}>Retry</Button></div> : null}
    </div>
  );
}
