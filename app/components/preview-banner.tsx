import Link from "next/link";
import { paperLabEnabled } from "@/lib/paper-lab";
import { strategiesEnabled } from "@/lib/strategies";

export function PreviewBanner() {
  if (process.env.NEXT_PUBLIC_DEPLOYMENT_ENV !== 'preview') return null;
  const prNumber = process.env.NEXT_PUBLIC_PREVIEW_PR_NUMBER;
  if (!prNumber) {
    return <aside aria-label="Preview environment" className="bg-panel-subtle px-3 py-1.5 text-center text-xs text-muted">Local review · Trading disabled</aside>;
  }
  return (
    <aside aria-label="Preview environment" className="fixed inset-x-0 bottom-0 z-[9999] bg-valley-ink px-4 py-2 text-center text-xs text-white">
      Preview PR #{prNumber} · {process.env.NEXT_PUBLIC_COMMIT_SHA?.slice(0, 7)} · Financial execution disabled · {paperLabEnabled() ? <><Link className="underline" href="/app/paper">Paper traders</Link> · </> : null}{strategiesEnabled() ? <><Link className="underline" href="/app/strategies">Strategies</Link> · </> : null}<a className="underline" href="/_preview/logout">Lock preview</a>
    </aside>
  );
}
