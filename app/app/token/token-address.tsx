"use client";
import { useEffect, useState } from "react";
import { Check as CheckIcon, Copy as CopyIcon } from "lucide-react";
import { InterfaceIcon } from "@/components/ui/interface-icon";

const MINT = "57vAaMsnAJXkvULtAz7fsi6gRn3bHRJFJsJV1okNpump";

export function TokenAddress() {
  const [status, setStatus] = useState<"idle" | "copied" | "error">("idle");

  useEffect(() => {
    if (status === "idle") return;
    const timer = window.setTimeout(() => setStatus("idle"), 3000);
    return () => window.clearTimeout(timer);
  }, [status]);

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(MINT);
      setStatus("copied");
    } catch {
      setStatus("error");
    }
  }

  return <div className="relative mt-[26px] max-w-full">
    <div className="inline-flex min-h-[44px] max-w-full items-center gap-[12px] rounded-[12px] bg-white py-[2px] pl-[14px] pr-[2px] shadow-ring">
      <span className="shrink-0 text-[12px] text-paper-500">Address</span>
      <a className="min-w-0 truncate font-mono text-[12px] text-paper-700 underline-offset-4 hover:text-brand-text hover:underline focus-visible:rounded-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" href={`https://solscan.io/token/${MINT}`} target="_blank" rel="noopener noreferrer" title={MINT} aria-label={`View official Oren mint ${MINT} on Solscan`}>
        <span className="at-most-1100:hidden">{MINT}</span><span className="hidden at-most-1100:inline" aria-hidden="true">57vAaMsn…1okNpump</span>
      </a>
      <button className="grid size-[40px] shrink-0 cursor-pointer place-items-center rounded-[10px] text-paper-600 transition-colors hover:bg-paper-100 hover:text-brand-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" type="button" onClick={copyAddress} aria-label={status === "copied" ? "Address copied" : "Copy token address"} title="Copy token address">
        <InterfaceIcon icon={status === "copied" ? CheckIcon : CopyIcon} size={16} strokeWidth={1.5} color="currentColor" aria-hidden="true" focusable="false" className="inline-block shrink-0 align-middle" />
      </button>
    </div>
    <span className="absolute top-full left-0 mt-[4px] text-[11px] text-brand-text" role="status">{status === "error" ? "Couldn’t copy. Open the address on Solscan to copy it." : ""}</span>
  </div>;
}
