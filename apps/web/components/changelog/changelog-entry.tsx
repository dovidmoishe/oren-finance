import { ArrowUpRight as ArrowUpRightIcon } from "lucide-react";

import Image from 'next/image';
import Link from 'next/link';
import type { ChangelogEntry as Entry } from '@/content/changelog/model.mjs';
import { formatReleaseDate } from '@/content/changelog/model.mjs';
import { ChangelogVideo } from './changelog-video';

const link = 'inline-flex min-h-[32px] items-center gap-[6px] text-[13.5px] font-medium underline-offset-4 hover:underline focus-visible:rounded-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

export function ChangelogEntry({ entry, detail = false, deferPoster = false }: { entry: Entry; detail?: boolean; deferPoster?: boolean; latest?: boolean }) {
  const Heading = detail ? 'h1' : 'h3';
  const captionId = `${entry.slug}-caption`;
  const hasMedia = !!entry.video || !!entry.screenshots?.length;
  return <article aria-labelledby={`${entry.slug}-title`} className="min-w-0">
    {hasMedia && <div className="mb-5 grid gap-3">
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

    {detail && <time className="mb-3 block text-sm text-paper-600" dateTime={entry.date}>{formatReleaseDate(entry.date)}{entry.release && ` · Oren ${entry.release}`}</time>}
    {entry.status === 'draft' && <p className="mb-2 text-sm text-warning">Draft preview</p>}
    <Heading className={detail ? 'text-4xl font-medium tracking-[-.04em]' : 'text-xl font-medium leading-snug tracking-[-.025em]'} id={`${entry.slug}-title`}>
      {detail ? entry.title : <Link className="hover:underline underline-offset-4 focus-visible:outline-focus" href={`/changelog/${entry.slug}`}>{entry.title}</Link>}
    </Heading>
    <p className="mt-2 text-[15px] leading-relaxed text-paper-700">{entry.summary}</p>
    {entry.sections?.map(section => <section className="mt-4 text-[15px] leading-relaxed" key={section.heading}>
      {detail ? <h2 className="font-medium">{section.heading}</h2> : <h4 className="font-medium">{section.heading}</h4>}
      <ul className="mt-1 list-disc space-y-1 pl-5 text-paper-700 marker:text-paper-400">
        {section.items.map((item, index) => <li key={index}>{typeof item === 'string' ? item : <>{detail && <strong className="font-medium text-valley-ink">{item.title}. </strong>}{item.description}</>}</li>)}
      </ul>
    </section>)}
    {entry.links?.length ? <div className="mt-3 flex flex-wrap items-center gap-x-5">
      {entry.links.map(item => <Link className={`${link} text-brand-text`} href={item.href} key={item.href}>{item.label}<ArrowUpRightIcon aria-hidden size={14} /></Link>)}
    </div> : null}
  </article>;
}
