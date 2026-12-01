import { ArrowUpRight as ArrowUpRightIcon, Check as CheckIcon } from "lucide-react";

import Image from 'next/image';
import Link from 'next/link';
import type { ChangelogEntry as Entry } from '@/content/changelog/model.mjs';
import { formatReleaseDate } from '@/content/changelog/model.mjs';
import { ChangelogVideo } from './changelog-video';

const badge = 'inline-flex items-center rounded-full bg-brand-soft px-[10px] py-[3px] text-[11.5px] font-medium text-brand-text ring-1 ring-brand-line';
const link = 'inline-flex min-h-[40px] items-center gap-[6px] text-[13.5px] font-medium underline-offset-4 hover:underline focus-visible:rounded-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

/**
 * One release as a card: the film or screenshot on top, then the title, summary and changes.
 * In the feed, changes show as a short checklist of titles; the permalink (`detail`) shows every description.
 */
export function ChangelogEntry({ entry, detail = false, deferPoster = false, latest = false }: { entry: Entry; detail?: boolean; deferPoster?: boolean; latest?: boolean }) {
  const Heading = detail ? 'h1' : 'h3';
  const ChangeHeading = detail ? 'h2' : 'h4';
  const captionId = `${entry.slug}-caption`;
  const hasMedia = !!entry.video || !!entry.screenshots?.length;
  const items = entry.sections?.flatMap(section => section.items) ?? [];
  // The latest release and permalinks show media full width; the rest of the feed puts it beside the text.
  const split = hasMedia && !detail && !latest;
  return <article aria-labelledby={`${entry.slug}-title`} className={`min-w-0 overflow-hidden rounded-[24px] bg-white shadow-ring ${split ? 'grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] items-start at-most-900:grid-cols-1' : ''}`}>
    {hasMedia && <div className={`grid gap-[10px] p-[10px] ${split ? 'at-most-900:pb-0' : 'pb-0'}`}>
      {entry.video && <figure className="m-0">
        <ChangelogVideo aria-describedby={captionId} aria-label={entry.video.label} className="block aspect-video h-auto w-full rounded-[16px] bg-paper-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" controls deferPoster={deferPoster} playsInline poster={entry.video.poster} preload="none" width={entry.video.width} height={entry.video.height}>
          <source src={entry.video.src} type="video/mp4" />
          <a href={entry.video.src}>Watch the film</a>
        </ChangelogVideo>
        <figcaption className="px-[18px] pt-[10px] text-[12px] leading-[1.6] text-paper-500" id={captionId}>{entry.video.caption}</figcaption>
      </figure>}
      {entry.screenshots?.map(image => <figure className="m-0 overflow-hidden rounded-[16px] bg-paper-100 ring-1 ring-valley-line" key={image.src}>
        <Image alt={image.alt} className="block h-auto w-full" height={image.height} sizes="(max-width: 767px) 100vw, 860px" src={image.src} unoptimized width={image.width} />
      </figure>)}
    </div>}

    <div className={`min-w-0 p-[28px] at-most-767:p-[20px] ${split ? 'pl-[18px] at-most-900:pl-[28px] at-most-767:pl-[20px]' : ''}`}>
      {(detail || latest || entry.status === 'draft') && <div className="mb-[14px] flex flex-wrap items-center gap-[8px]">
        {latest && <span className="inline-flex items-center rounded-full bg-valley-ink px-[10px] py-[3px] text-[11.5px] font-medium text-white">Latest</span>}
        {detail && entry.sections?.map(section => <span className={badge} key={section.heading}>{section.heading}</span>)}
        {detail && <time className="text-[13px] text-paper-500" dateTime={entry.date}>{formatReleaseDate(entry.date)}</time>}
        {entry.status === 'draft' && <span className="inline-flex items-center rounded-full bg-[color-mix(in_srgb,var(--warning)_12%,white)] px-[10px] py-[3px] text-[11.5px] font-medium text-warning">Draft preview</span>}
      </div>}

      <Heading className={detail ? 'text-balance text-[clamp(2rem,4vw,3rem)] font-medium leading-[1.02] tracking-[-.055em]' : 'text-balance text-[clamp(1.5rem,2.4vw,1.875rem)] font-medium leading-[1.12] tracking-[-.045em]'} id={`${entry.slug}-title`}>
        {detail ? entry.title : <Link className="rounded-[4px] transition-colors hover:text-brand-text focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus" href={`/changelog/${entry.slug}`}>{entry.title}</Link>}
      </Heading>
      <p className="mt-[10px] max-w-[640px] text-pretty text-[15px] leading-[1.65] text-paper-700 at-most-767:text-[14px]">{entry.summary}</p>

      {items.length > 0 && (detail
        ? <ul className="mt-[24px] grid gap-[18px] border-t border-valley-line pt-[24px]">
          {items.map((item, index) => <li className="flex gap-[12px]" key={index}>
            <span aria-hidden className="mt-[3px] grid size-[20px] shrink-0 place-items-center rounded-full bg-brand-soft text-brand"><CheckIcon size={12} strokeWidth={2.2} /></span>
            {typeof item === 'string' ? <p className="text-[14.5px] leading-[1.6] text-paper-700">{item}</p> : <div>
              <ChangeHeading className="text-[15px] font-medium tracking-[-.015em]">{item.title}</ChangeHeading>
              <p className="mt-[3px] text-pretty text-[14px] leading-[1.65] text-valley-muted">{item.description}</p>
            </div>}
          </li>)}
        </ul>
        : <ul className="mt-[18px] flex flex-wrap gap-[8px]">
          {items.map((item, index) => <li className="inline-flex items-center gap-[7px] rounded-full bg-paper-100 py-[6px] pl-[8px] pr-[12px] text-[13px] text-paper-800" key={index}>
            <CheckIcon aria-hidden className="shrink-0 text-brand" size={13} strokeWidth={2.2} />{typeof item === 'string' ? item : item.title}
          </li>)}
        </ul>)}

      {entry.links?.length ? <div className="mt-[18px] flex flex-wrap items-center gap-x-[22px] gap-y-[4px]">
        {entry.links?.map(item => <Link className={`${link} text-brand-text`} href={item.href} key={item.href}>{item.label}<ArrowUpRightIcon aria-hidden size={14} /></Link>)}
      </div> : null}
    </div>
  </article>;
}
