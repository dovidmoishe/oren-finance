import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { JsonLd } from "@/components/seo/json-ld";
import { formatDate } from "@/components/ui/utils";
import { SITE_NAME, articleCardImage, blogPostingJsonLd, breadcrumbJsonLd, faqJsonLd, pageMetadata } from "@/lib/seo";
import { postDate, type Post } from "./posts";

export function publishedOn(post: Post) {
  return "date" in post ? post.date : postDate;
}

export function postMetadata(post: Post) {
  return pageMetadata({
    title: post.metaTitle,
    description: post.summary,
    path: `/blog/${post.slug}`,
    image: articleCardImage("blog", post.slug, post.title),
    article: { publishedTime: publishedOn(post) },
  });
}

const MARKDOWN_LINK = /\[([^\]]+)\]\(([^)\s]+)\)/g;

/** FAQ answer without its [label](href) links, for structured data. */
export function plainText(text: string) {
  return text.replace(MARKDOWN_LINK, "$1");
}

/** FAQ answer with its [label](href) links rendered. Paths starting with / stay in the app. */
export function RichText({ text }: { text: string }) {
  const nodes: React.ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(MARKDOWN_LINK)) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const label = match[1] ?? "";
    const href = match[2] ?? "";
    nodes.push(href.startsWith("/") ? <Link key={match.index} href={href}>{label}</Link> : <a key={match.index} href={href}>{label}</a>);
    last = match.index + match[0].length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return <>{nodes}</>;
}

export function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="my-7 overflow-x-auto">
      <table className="w-full min-w-[32rem] border-collapse text-left text-sm leading-relaxed">
        <thead>
          <tr className="border-b border-valley-ink">
            {head.map((label) => <th key={label} scope="col" className="py-2 pr-4 font-medium">{label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-b border-valley-line align-top">
              {row.map((cell, cellIndex) => <td key={cellIndex} className="py-3 pr-4">{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PostLayout({ post, sections, faq, children }: {
  post: Post;
  sections: { id: string; label: string }[];
  /** Plain answers, matching the questions rendered in the post. */
  faq?: { question: string; answer: string }[];
  children: React.ReactNode;
}) {
  const published = publishedOn(post);
  const path = `/blog/${post.slug}`;
  return (
    <article>
      <JsonLd data={blogPostingJsonLd(path, { title: post.title, summary: post.summary, date: published, image: articleCardImage("blog", post.slug, post.title).url })} />
      <JsonLd data={breadcrumbJsonLd([{ name: SITE_NAME, path: "/" }, { name: "Blog", path: "/blog" }, { name: post.title, path }])} />
      {faq && faq.length > 0 ? <JsonLd data={faqJsonLd(faq)} /> : null}
      <Link href="/blog" className="inline-flex items-center gap-2 text-sm underline-offset-4 hover:underline"><ArrowLeft size={15} aria-hidden /> Oren Blog</Link>
      <header className="my-6 border-y border-valley-line py-7 md:py-10">
        <p className="text-sm text-valley-muted"><time dateTime={published}>{formatDate(published, "en-US", "UTC", "Not updated", { month: "long" })}</time></p>
        <h1 className="my-5 max-w-[24ch] text-balance font-medium text-[clamp(2rem,3.8vw,3.5rem)] leading-[1.08] tracking-[-.04em]">{post.title}</h1>
        <p className="max-w-xl text-lg leading-relaxed text-valley-muted">{post.summary}</p>
        <p className="mt-5 text-sm font-medium">By the Oren team</p>
      </header>
      <div className="mt-8 grid gap-8 lg:mt-12 lg:grid-cols-[minmax(10rem,1fr)_minmax(0,42rem)_minmax(0,.6fr)]">
        <nav aria-label="In this post" className="self-start border-l border-valley-line pl-4 text-sm lg:sticky lg:top-28">
          <p className="mb-2 font-medium">In this post</p>
          <ul className="space-y-2 text-valley-muted">
            {sections.map((section) => <li key={section.id}><a className="hover:underline" href={`#${section.id}`}>{section.label}</a></li>)}
          </ul>
        </nav>
        <div className="min-w-0 space-y-5 text-[1.075rem] leading-[1.75] [&_a]:underline [&_a]:underline-offset-4 [&_h2]:mt-12 [&_h2]:scroll-mt-28 [&_h2]:font-medium [&_h2]:text-3xl [&_h2]:leading-tight [&_h2]:tracking-tight [&_h3]:mt-8 [&_h3]:scroll-mt-28 [&_h3]:font-medium [&_h3]:text-xl [&_h3]:leading-snug">
          {children}
          {post.stocks.length > 0 && <p>
            Read {post.stocks.map((stock, index) => <span key={stock.slug}>{index > 0 ? ", " : ""}<a href={`/app/stocks/${stock.slug}`}>{stock.label}</a></span>)} on Oren before you review a trade.
          </p>}
          <p className="border-t border-valley-line pt-5 text-sm italic text-valley-muted">This is information, not investment advice.</p>
        </div>
      </div>
    </article>
  );
}
