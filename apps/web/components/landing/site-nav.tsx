import Link from "next/link";
import { OrenLogo } from "@/components/brand/oren-logo";
import { LandingHeader } from "./landing-header";
import { NavAccountButton } from "./nav-account-button";

const LINKS = [
  { label: "Markets", href: "/app/markets" },
  { label: "Agents", href: "/agents" },
  { label: "Token", href: "/token" },
  { label: "Roadmap", href: "/roadmap" },
  { label: "Changelog", href: "/changelog" },
] as const;

/** The site's top navigation: full width at the top, a floating card after scrolling. */
export function SiteNav({ current }: { current?: (typeof LINKS)[number]["href"] }) {
  return <LandingHeader>
    <nav aria-label="Main navigation" className="agents-nav">
      <Link aria-label="Oren home" className="flex items-center gap-2.5" href="/">
        <OrenLogo className="h-7 w-7" size={28} />
        {/* On narrow phones the mascot carries the brand, leaving the header room to breathe. */}
        <span className="text-[15px] font-semibold tracking-[0.16em] max-[420px]:sr-only">OREN</span>
      </Link>
      <div className="agents-nav-links">
        {LINKS.map((link) => <Link aria-current={current === link.href ? "page" : undefined} className="transition-colors hover:text-valley-ink" href={link.href} key={link.href}>{link.label}</Link>)}
        {/* A full page load on purpose: /wrapped runs its own sign-in. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className="transition-colors hover:text-valley-ink" href="/wrapped">Wrapped</a>
      </div>
      <div className="agents-nav-right">
        <NavAccountButton />
      </div>
    </nav>
  </LandingHeader>;
}
