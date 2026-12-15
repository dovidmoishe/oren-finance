import { ArrowLeft, ArrowRight } from 'lucide-react';
import Link from 'next/link';
import type { ChangelogEntry as Entry } from '@/content/changelog/model.mjs';
import { formatReleaseDate, formatReleaseMonth, groupByMonth, releaseDays } from '@/content/changelog/model.mjs';
import { ChangelogEntry } from './changelog-entry';

type Page = { page: number; pageCount: number; total: number; entries: Entry[] };

export const changelogPageHref = (page: number) => page <= 1 ? '/changelog' : `/changelog/page/${page}`;

const shortDate = (date: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));

/** One square per day since the first release. Lavender days shipped something; darker days shipped more. */
function ReleaseStrip({ entries }: { entries: Entry[] }) {
  const days = releaseDays(entries);
  if (!days.length) return null;
  const tone = (count: number) => count >= 3 ? 'bg-lilac-700' : count === 2 ? 'bg-lilac-500' : count === 1 ? 'bg-lilac-300' : 'bg-paper-200';
  return <div className="w-full max-w-[420px]">
    <div className="flex items-baseline justify-between gap-[16px]">
      <p className="text-[13px] font-medium text-paper-700"><span className="font-money tabular-nums">{entries.length}</span> updates</p>
      <p className="text-[12.5px] text-paper-500">{shortDate(days[0].date, { month: 'short', day: 'numeric' })} – {shortDate(days.at(-1)!.date, { month: 'short', day: 'numeric' })}</p>
    </div>
    <ol aria-label="Releases by day" className="mt-[14px] flex flex-wrap gap-[4px]">
      {days.map(day => {
        const label = `${formatReleaseDate(day.date)}: ${day.entries.length ? day.entries.map(entry => entry.title).join(', ') : 'no release'}`;
        const square = `block size-[12px] rounded-[3px] ${tone(day.entries.length)}`;
        return <li key={day.date}>{day.entries.length
          ? <Link aria-label={label} className={`${square} transition-transform hover:scale-125 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:hover:scale-100`} href={`/changelog/${day.entries[0].slug}`} title={label} />
          : <span aria-hidden className={square} title={label} />}</li>;
      })}
    </ol>
  </div>;
}

function Pagination({ page, pageCount }: { page: number; pageCount: number }) {
  if (pageCount <= 1) return null;
  const step = 'inline-flex h-[40px] items-center gap-[8px] rounded-[10px] px-[14px] text-[13.5px] font-medium';
  const live = `${step} text-paper-800 hover:bg-paper-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus`;
  const dead = `${step} text-paper-400`;
  return <nav aria-label="Changelog pages" className="mt-[56px] flex items-center justify-between gap-[12px] at-most-767:mt-[40px] max-sm:flex-wrap">
    {page > 1 ? <Link className={live} href={changelogPageHref(page - 1)} rel="prev"><ArrowLeft aria-hidden size={15} />Newer</Link> : <span aria-hidden className={dead}><ArrowLeft size={15} />Newer</span>}
    <ol className="flex items-center gap-[4px] max-sm:order-first max-sm:w-full max-sm:justify-center">
      {Array.from({ length: pageCount }, (_, index) => index + 1).map(number => <li key={number}>
        <Link aria-current={number === page ? 'page' : undefined} aria-label={`Page ${number}`} className={`grid size-[40px] place-items-center rounded-full font-money text-[13.5px] tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${number === page ? 'bg-valley-ink text-white' : 'text-paper-600 hover:bg-white hover:text-valley-ink hover:shadow-ring'}`} href={changelogPageHref(number)}>{number}</Link>
      </li>)}
    </ol>
    {page < pageCount ? <Link className={live} href={changelogPageHref(page + 1)} rel="next">Older<ArrowRight aria-hidden size={15} /></Link> : <span aria-hidden className={dead}>Older<ArrowRight size={15} /></span>}
  </nav>;
}

export function ChangelogFeed({ page, all }: { page: Page; all: Entry[] }) {
  const firstVideoSlug = page.entries.find(entry => entry.video)?.slug;
  return <div className="mx-auto max-w-[880px]">
    <header className="flex items-center justify-between gap-7 py-12 at-most-767:flex-col at-most-767:items-start at-most-767:py-8">
      <h1 className="text-[clamp(2rem,4vw,2.75rem)] font-medium leading-tight tracking-[-.05em]">
        Changelog{page.page > 1 && <span className="block text-base tracking-normal text-paper-500">Page {page.page} of {page.pageCount}</span>}
      </h1>
      <ReleaseStrip entries={all} />
    </header>

    {page.entries.length ? groupByMonth(page.entries).map(group => <section aria-labelledby={`month-${group.month}`} className="[&+&]:mt-10" key={group.month}>
      <h2 className="border-b border-valley-line pb-4 text-lg font-medium tracking-[-.025em]" id={`month-${group.month}`}>{formatReleaseMonth(group.month)}</h2>
      <ol className="divide-y divide-valley-line">
        {group.entries.map(entry => <li className="grid grid-cols-[104px_minmax(0,1fr)] gap-6 py-7 at-most-767:grid-cols-1 at-most-767:gap-2" key={entry.slug}>
          <time className="pt-1 text-sm tabular-nums text-paper-600" dateTime={entry.date}>{shortDate(entry.date, { month: 'short', day: 'numeric' })}</time>
          <ChangelogEntry deferPoster={entry.slug !== firstVideoSlug} entry={entry} />
        </li>)}
      </ol>
    </section>) : <p className="text-sm text-paper-600">Our next update will appear here. See you soon.</p>}

    <Pagination page={page.page} pageCount={page.pageCount} />
  </div>;
}
