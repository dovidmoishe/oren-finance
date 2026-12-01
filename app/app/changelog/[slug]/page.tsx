
import { ArrowLeft as ArrowLeftIcon, ArrowRight as ArrowRightIcon } from "lucide-react";

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChangelogEntry } from '@/components/changelog/changelog-entry';
import { getChangelog, getChangelogEntry, getChangelogNeighbours } from '@/content/changelog';
import { formatReleaseDate } from '@/content/changelog/model.mjs';
import { JsonLd } from '@/components/seo/json-ld';
import { DEFAULT_OG_IMAGE, changelogJsonLd, pageMetadata } from '@/lib/seo';

type Props = { params: Promise<{ slug: string }> };
type Entry = NonNullable<ReturnType<typeof getChangelogEntry>>;

export function generateStaticParams() { return getChangelog().map(entry => ({ slug: entry.slug })); }

/** The film poster or first screenshot. Entries without media use the site image. */
function socialImage(entry: Entry) {
  const screenshot = entry.screenshots?.[0];
  if (entry.video) return { url: entry.video.poster, alt: entry.title };
  return screenshot ? { url: screenshot.src, width: screenshot.width, height: screenshot.height, alt: entry.title } : undefined;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const entry = getChangelogEntry((await params).slug);
  if (!entry) notFound();
  if (entry.status === 'draft') return { title: 'Draft preview', robots: { index: false, follow: false } };
  return pageMetadata({
    title: entry.title,
    description: entry.summary,
    path: `/changelog/${entry.slug}`,
    image: socialImage(entry) ?? DEFAULT_OG_IMAGE,
    socialTitle: entry.title,
    article: { publishedTime: `${entry.date}T12:00:00Z` },
  });
}

export default async function EntryPage({ params }: Props) {
  const entry = getChangelogEntry((await params).slug);
  if (!entry) notFound();
  const { newer, older } = getChangelogNeighbours(entry.slug);
  return <>
    {entry.status === 'published' && <JsonLd data={changelogJsonLd({ ...entry, image: socialImage(entry)?.url })} />}
    <div className="mx-auto max-w-[880px] pt-[24px]">
      <Link className="mb-[20px] inline-flex min-h-[40px] items-center gap-[8px] text-[13.5px] font-medium text-paper-600 underline-offset-4 hover:text-valley-ink hover:underline focus-visible:rounded-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" href="/changelog"><ArrowLeftIcon aria-hidden size={15} />All updates</Link>
      <ChangelogEntry detail entry={entry} />
      {(newer || older) && <nav aria-label="More updates" className="mt-[24px] grid grid-cols-2 gap-[12px] at-most-640:grid-cols-1">
        {[{ item: older, direction: 'Older' as const }, { item: newer, direction: 'Newer' as const }].map(({ item, direction }) => item
          ? <Link className={`group flex min-h-[96px] flex-col justify-between rounded-[20px] bg-white p-[18px] shadow-ring transition-shadow hover:shadow-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${direction === 'Newer' ? 'items-end text-right' : ''}`} href={`/changelog/${item.slug}`} key={direction} rel={direction === 'Newer' ? 'next' : 'prev'}>
            <span className="flex items-center gap-[6px] text-[12.5px] text-paper-500">{direction === 'Older' && <ArrowLeftIcon aria-hidden size={14} />}{direction} · <time dateTime={item.date}>{formatReleaseDate(item.date)}</time>{direction === 'Newer' && <ArrowRightIcon aria-hidden size={14} />}</span>
            <span className="mt-[10px] text-balance text-[16px] font-medium tracking-[-.02em] transition-colors group-hover:text-brand-text">{item.title}</span>
          </Link>
          : <span aria-hidden className="at-most-640:hidden" key={direction} />)}
      </nav>}
    </div>
  </>;
}
