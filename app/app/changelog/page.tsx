import type { Metadata } from 'next';
import { ChangelogFeed } from '@/components/changelog/changelog-feed';
import { getChangelog, getChangelogPage, previewDrafts } from '@/content/changelog';
import { pageMetadata } from '@/lib/seo';

export const metadata: Metadata = pageMetadata({
  title: 'Changelog',
  description: 'The latest releases, improvements, and films from Oren.',
  path: '/changelog',
  ...(previewDrafts ? { robots: { index: false, follow: false } } : {}),
});

export default function ChangelogPage() {
  return <ChangelogFeed all={getChangelog()} page={getChangelogPage(1)!} />;
}
