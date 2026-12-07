export function PreviewBanner() {
  if (process.env.NEXT_PUBLIC_DEPLOYMENT_ENV !== 'preview') return null;
  const prNumber = process.env.NEXT_PUBLIC_PREVIEW_PR_NUMBER;
  if (!prNumber) {
    return <aside aria-label="Preview environment" className="bg-panel-subtle px-3 py-1.5 text-center text-xs text-muted">Local review · Trading disabled</aside>;
  }
  return (
    <aside aria-label="Preview environment" className="fixed inset-x-0 bottom-0 z-[9999] bg-valley-ink px-4 py-2 text-center text-xs text-white">
      Preview PR #{prNumber} · {process.env.NEXT_PUBLIC_COMMIT_SHA?.slice(0, 7)} · Financial execution disabled · <a href="/_preview/logout" style={{ textDecoration: 'underline' }}>Lock preview</a>
    </aside>
  );
}
