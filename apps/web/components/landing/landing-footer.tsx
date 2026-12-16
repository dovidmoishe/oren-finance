import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { OrenLogo } from "@/components/brand/oren-logo";
import { CookieSettingsButton } from "@/components/consent/cookie-consent";

/** `file` links go to a download, so they skip client-side navigation and prefetch. */
type FooterLink = { label: string; href: string; external?: boolean; file?: boolean };

type Translate = Awaited<ReturnType<typeof getTranslations<"landing">>>;

const groups = (t: Translate): { title: string; links: FooterLink[] }[] => [
  { title: "Product", links: [
    { label: "Markets", href: "/app/markets" },
    { label: "Portfolio", href: "/app/portfolio" },
    { label: "Explore", href: "/app/explore" },
    { label: "Autonomous (waitlist)", href: "/autonomous" },
    { label: "Oren Bench", href: "/bench" },
    { label: "Crypto Wrapped", href: "/wrapped/crypto" },
    { label: "Stocks Wrapped", href: "/wrapped/stocks" },
  ] },
  { title: "Agents", links: [
    { label: "Connect an agent", href: "/agents" },
    { label: "How it works", href: "/#how-it-works" },
    { label: "FAQ", href: "/#faq" },
    { label: "Launch Oren", href: "/app" },
    { label: t("androidAppFooter"), href: "/android", file: true },
  ] },
  { title: "Project", links: [
    { label: "Roadmap", href: "/roadmap" },
    { label: "Blog", href: "/blog" },
    { label: "Changelog", href: "/changelog" },
    { label: "$OREN", href: "/token" },
    { label: "Brand kit", href: "/brand" },
    { label: "X", href: "https://x.com/orenfinance_", external: true },
    { label: "Telegram", href: "https://t.me/orendotfinance", external: true },
  ] },
];

const linkClass = "inline-flex min-h-[32px] items-center text-[14.5px] text-valley-muted transition-colors hover:text-valley-ink focus-visible:rounded-[3px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--focus) at-most-700:min-h-[40px]";

const legalLinkClass = "inline-flex min-h-[32px] items-center transition-colors hover:text-valley-ink focus-visible:rounded-[3px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--focus)";

/** Plain footer: brand and one line on the left, three link columns, then a quiet bottom row. */
export async function LandingFooter() {
  const t = await getTranslations("landing");
  return <footer className="bg-paper-50" id="footer">
    <div className="mx-auto max-w-[1280px] px-[48px] pb-[36px] pt-[56px] at-most-1023:px-[32px] at-most-700:px-[20px] at-most-700:pt-[44px]">
      <div className="grid grid-cols-[1fr_1.45fr] gap-[64px] pb-[44px] at-most-1023:grid-cols-[.8fr_1.4fr] at-most-1023:gap-[40px] at-most-700:grid-cols-1 at-most-700:gap-[36px] at-most-700:pb-[32px]">
        <div>
          <Link aria-label="Oren home" className="inline-flex items-center gap-[10px] rounded-[3px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--focus)" href="/">
            <OrenLogo size={28} />
            <span className="text-[15px] font-semibold tracking-[.16em] text-valley-ink">OREN</span>
          </Link>
          <p className="mt-[18px] max-w-[280px] text-pretty text-[14.5px] leading-[1.6] text-valley-muted">Trade tokenized stocks with an AI agent, within limits you set.</p>
        </div>
        <nav aria-label="Footer" className="grid grid-cols-3 gap-[32px] at-most-700:grid-cols-2 at-most-700:gap-y-[28px]">
          {groups(t).map((group) => <div key={group.title}>
            <h3 className="text-[14.5px] font-medium text-valley-ink">{group.title}</h3>
            <ul className="mt-[12px] grid gap-[2px]">
              {group.links.map((link) => <li key={link.label}>
                {link.external
                  ? <a className={linkClass} href={link.href} rel="noopener noreferrer" target="_blank">{link.label}<span className="sr-only"> (opens in a new tab)</span></a>
                  : link.file || link.href.startsWith("/#")
                    ? <a className={linkClass} href={link.href}>{link.label}</a>
                    : <Link className={linkClass} href={link.href}>{link.label}</Link>}
              </li>)}
            </ul>
          </div>)}
        </nav>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-[24px] gap-y-[8px] border-t border-valley-line pt-[22px] text-[13.5px] text-paper-500">
        <div className="flex flex-wrap items-center gap-x-[20px]">
          <p>© {new Date().getFullYear()} Oren</p>
          <Link className={legalLinkClass} href="/terms">Terms</Link>
          <Link className={legalLinkClass} href="/privacy">Privacy</Link>
          <CookieSettingsButton className={legalLinkClass}>Cookie settings</CookieSettingsButton>
        </div>
        <p>Built on Solana</p>
      </div>
    </div>
    <div aria-hidden="true" className="pointer-events-none mx-auto h-[clamp(64px,15.5vw,214px)] max-w-[1280px] select-none overflow-hidden px-[48px] at-most-1023:px-[32px] at-most-700:px-[20px]">
      <p className="bg-[linear-gradient(to_bottom,#ddd5ea_0%,#e9e3ee_38%,rgb(249_249_247/0)_78%)] bg-clip-text text-center text-[clamp(84px,21.5vw,296px)] font-semibold leading-[.86] tracking-[.14em] text-transparent [text-indent:.14em]">OREN</p>
    </div>
  </footer>;
}
