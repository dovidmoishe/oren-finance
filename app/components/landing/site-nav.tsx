import Link from "next/link";
import { AgentClientLinks } from "@/app/agents/agent-clients";
import { OrenLogo } from "@/components/brand/oren-logo";
import { WrappedButton } from "@/components/wrapped/wrapped-button";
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
      </div>
      <div className="agents-nav-right">
        <WrappedButton className="text-valley-ink at-most-640:me-1.5 at-most-640:px-3" phoneLabel="Wrapped" />
        <AgentClientLinks />
        <NavAccountButton />
      </div>
    </nav>
  </LandingHeader>;
}
