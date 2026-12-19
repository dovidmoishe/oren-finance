import { getChangelog, getChangelogEntry } from "@/content/changelog";
import { entryKind, formatReleaseDate } from "@/content/changelog/model.mjs";
import { renderArticleCard } from "@/lib/article-og";

// Drawn once per published entry at build time. Drafts and unknown slugs are a 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return getChangelog().map((entry) => ({ slug: entry.slug }));
}

export async function GET(_request: Request, { params }: RouteContext<"/og/changelog/[slug]">) {
  const entry = getChangelogEntry((await params).slug);
  if (!entry) return new Response("Not found", { status: 404 });
  return renderArticleCard({ kind: entryKind(entry), title: entry.title, date: formatReleaseDate(entry.date), slug: entry.slug });
}
