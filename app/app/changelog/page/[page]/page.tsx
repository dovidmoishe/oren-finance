import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ChangelogFeed } from '@/components/changelog/changelog-feed';
import { getChangelog, getChangelogPage, previewDrafts } from '@/content/changelog';
import { CHANGELOG_PAGE_SIZE, parsePageParam } from '@/content/changelog/model.mjs';
import { pageMetadata } from '@/lib/seo';

type Props = { params: Promise<{ page: string }> };

export const dynamicParams = false;

/** Page 1 is /changelog itself, so only later pages are generated here. */
export function generateStaticParams() {
  const pageCount = Math.ceil(getChangelog().length / CHANGELOG_PAGE_SIZE);
  return Array.from({ length: Math.max(0, pageCount - 1) }, (_, index) => ({ page: String(index + 2) }));
}

async function resolve(params: Props['params']) {
  const number = parsePageParam((await params).page);
  // Page 1 lives at /changelog only, so it has one canonical URL.
  const page = number && number > 1 ? getChangelogPage(number) : undefined;
  if (!page) notFound();
  return page;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = await resolve(params);
  return pageMetadata({
    title: `Changelog, page ${page.page}`,
    description: `Earlier releases and improvements from Oren, page ${page.page} of ${page.pageCount}.`,
    path: `/changelog/page/${page.page}`,
    ...(previewDrafts ? { robots: { index: false, follow: false } } : {}),
  });
}

export default async function ChangelogArchivePage({ params }: Props) {
  return <ChangelogFeed all={getChangelog()} page={await resolve(params)} />;
}
