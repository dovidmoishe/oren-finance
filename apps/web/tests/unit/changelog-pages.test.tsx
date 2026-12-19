// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import type { AnchorHTMLAttributes } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { paginateEntries, type ChangelogEntry as Entry } from "@/content/changelog/model.mjs";

/**
 * The real `@/content/changelog` loader reads `content/changelog/*.json` once per
 * process. Its directory listing and reads come from the entries each test sets.
 */
const files = vi.hoisted(() => ({ entries: {} as Record<string, unknown> }));
vi.mock("node:fs", async (original) => {
  const fs = await original<typeof import("node:fs")>();
  const inChangelog = (target: unknown) => String(target).replaceAll("\\", "/").includes("content/changelog");
  const readdirSync = ((target: string, ...rest: unknown[]) =>
    inChangelog(target) ? Object.keys(files.entries) : (fs.readdirSync as (...args: unknown[]) => unknown)(target, ...rest)) as typeof fs.readdirSync;
  const readFileSync = ((target: string, ...rest: unknown[]) => {
    if (!inChangelog(target)) return (fs.readFileSync as (...args: unknown[]) => unknown)(target, ...rest);
    const name = String(target).split(/[\\/]/).at(-1)!;
    return JSON.stringify(files.entries[name]);
  }) as typeof fs.readFileSync;
  return { ...fs, default: { ...fs, readdirSync, readFileSync }, readdirSync, readFileSync };
});
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("404"); } }));
vi.mock("next/link", () => ({ default: ({ children, href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) => <a href={String(href)} {...props}>{children}</a> }));
vi.mock("@/components/seo/json-ld", () => ({ JsonLd: () => null }));

const release = { slug: "release", date: "2026-10-31", status: "published", title: "Release", summary: "Something shipped." };
const film = (slug: string): Entry => ({
  slug, date: "2026-11-26", status: "published", title: slug, summary: "An update.",
  video: { src: `/videos/${slug}.mp4`, poster: `/videos/${slug}.png`, width: 1920, height: 1080, label: `${slug} film`, caption: `${slug} caption` },
} as Entry);
const textOnly = (slug: string): Entry => ({ slug, date: "2026-11-26", status: "published", title: slug, summary: "An update." } as Entry);
const props = (slug: string) => ({ params: Promise.resolve({ slug }) });

async function loadRoute(nodeEnv: string, entries: Record<string, unknown>) {
  files.entries = entries;
  vi.stubEnv("NODE_ENV", nodeEnv);
  vi.stubEnv("OREN_CHANGELOG_PREVIEW", "1");
  vi.resetModules();
  return import("@/app/changelog/[slug]/page");
}

/** Later films attach posters only near the viewport; this observer never fires on its own. */
const observers: Array<{ callback: IntersectionObserverCallback; options?: IntersectionObserverInit; target?: Element; disconnects: number }> = [];
class FakeObserver {
  record: (typeof observers)[number];
  constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
    this.record = { callback, options, disconnects: 0 };
    observers.push(this.record);
  }
  observe(target: Element) { this.record.target = target; }
  disconnect() { this.record.disconnects++; }
}

beforeEach(() => {
  observers.length = 0;
  vi.stubGlobal("IntersectionObserver", FakeObserver);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const intersect = (index: number, isIntersecting: boolean) =>
  observers[index].callback([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver);

describe("changelog permalink route", () => {
  const entries = { "published.json": release, "draft.json": { ...release, slug: "secret", status: "draft", title: "Secret announcement" } };

  it("hides drafts from production params, metadata and the page", async () => {
    const route = await loadRoute("production", entries);
    await expect(route.default(props("missing"))).rejects.toThrow("404");
    await expect(route.generateMetadata(props("missing"))).rejects.toThrow("404");
    expect((await route.generateMetadata(props("release"))).alternates?.canonical).toBe("/changelog/release");
    expect(route.generateStaticParams().map((p) => p.slug)).toEqual(["release"]);
    await expect(route.default(props("secret"))).rejects.toThrow("404");
    await expect(route.generateMetadata(props("secret"))).rejects.toThrow("404");
  });

  it("previews drafts in development without indexing or leaking their title", async () => {
    const route = await loadRoute("development", entries);
    expect(route.generateStaticParams()).toHaveLength(2);
    const metadata = await route.generateMetadata(props("secret"));
    expect(metadata.robots).toMatchObject({ index: false });
    expect(String(metadata.title)).not.toContain("Secret announcement");
    render(await route.default(props("secret")));
    expect(screen.getByRole("heading", { level: 1, name: "Secret announcement" })).toBeInTheDocument();
  });

  it("loads the permalink film's poster eagerly and shares the drawn title card", async () => {
    const route = await loadRoute("production", { "permalink.json": film("permalink") });
    render(await route.default(props("permalink")));
    expect(screen.getByLabelText("permalink film")).toHaveAttribute("poster", "/videos/permalink.png");
    const { openGraph } = await route.generateMetadata(props("permalink"));
    expect(openGraph?.images).toEqual([expect.objectContaining({ url: "/og/changelog/permalink", width: 1200, height: 630 })]);
  });
});

it("keeps the oldest page and both adjacent pages reachable in a five-page feed", async () => {
  const { ChangelogFeed } = await import("@/components/changelog/changelog-feed");
  const entries = Array.from({ length: 21 }, (_, index) => textOnly(`release-${index}`));
  render(<ChangelogFeed all={entries} page={paginateEntries(entries, 2, 5)!} />);
  expect(screen.getByRole("link", { name: "Newer" })).toHaveAttribute("href", "/changelog");
  expect(screen.getByRole("link", { name: "Older" })).toHaveAttribute("href", "/changelog/page/3");
  expect(screen.getByRole("link", { name: "Page 5" })).toHaveAttribute("href", "/changelog/page/5");
});

describe("changelog feed films", () => {
  async function renderFeed(entries: Entry[]) {
    const { ChangelogFeed } = await import("@/components/changelog/changelog-feed");
    return render(<ChangelogFeed all={entries} page={paginateEntries(entries, 1, 50)!} />);
  }

  it("gives only the first film a poster up front, with accessible playable videos", async () => {
    const { container } = await renderFeed([textOnly("text-only"), film("first"), film("second"), film("third")]);
    const videos = [...container.querySelectorAll("video")];
    expect(videos).toHaveLength(3);
    expect(videos[0]).toHaveAttribute("poster", "/videos/first.png");
    for (const video of videos.slice(1)) expect(video).not.toHaveAttribute("poster");
    for (const video of videos) {
      expect(video).toHaveAttribute("controls");
      expect(video.playsInline).toBe(true);
      expect(video).toHaveAttribute("preload", "none");
      expect(video).toHaveAttribute("width", "1920");
      expect(video).toHaveAttribute("height", "1080");
      expect(video).toHaveAccessibleName(/ film$/);
    }
    for (const slug of ["first", "second", "third"]) {
      expect(screen.getByLabelText(`${slug} film`)).toHaveAccessibleDescription(`${slug} caption`);
      expect(container.querySelector(`source[src="/videos/${slug}.mp4"]`)).not.toBeNull();
    }
  });

  it("renders no video for releases without a film", async () => {
    const { container, unmount } = await renderFeed([textOnly("no-film")]);
    expect(container.querySelector("video")).toBeNull();
    unmount();
    expect((await renderFeed([])).container.querySelector("video")).toBeNull();
  });
});

describe("ChangelogVideo", () => {
  async function mount(deferPoster: boolean) {
    const { ChangelogVideo } = await import("@/components/changelog/changelog-video");
    const view = render(<ChangelogVideo aria-label="later film" deferPoster={deferPoster} poster="/videos/later.png" />);
    return { ...view, video: screen.getByLabelText("later film") };
  }

  it("attaches a later poster near the viewport and disconnects after loading and on unmount", async () => {
    const { video, unmount } = await mount(true);
    expect(video).not.toHaveAttribute("poster");
    expect(observers[0].options?.rootMargin).toBe("100% 0px");
    expect(observers[0].target).toBe(video);
    intersect(0, false);
    expect(video).not.toHaveAttribute("poster");
    intersect(0, true);
    expect(video).toHaveAttribute("poster", "/videos/later.png");
    expect(observers[0].disconnects).toBe(1);
    unmount();
    expect(observers[0].disconnects).toBe(2);
  });

  it("disconnects when unmounted before reaching the viewport", async () => {
    (await mount(true)).unmount();
    expect(observers[0].disconnects).toBe(1);
  });

  it("shows an eager poster without an observer", async () => {
    const { video } = await mount(false);
    expect(video).toHaveAttribute("poster", "/videos/later.png");
    expect(observers).toHaveLength(0);
  });

  it("attaches the poster right after mount when IntersectionObserver is unavailable", async () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    const { renderToString } = await import("react-dom/server");
    const { ChangelogVideo } = await import("@/components/changelog/changelog-video");
    expect(renderToString(<ChangelogVideo deferPoster poster="/videos/later.png" />)).not.toContain("poster");
    const { video } = await mount(true);
    expect(video).toHaveAttribute("poster", "/videos/later.png");
  });
});
