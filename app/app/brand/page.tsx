import type { Metadata } from "next";
import type { ReactNode } from "react";
import Image from "next/image";
import { ArrowRight, Check, Download, X } from "lucide-react";
import { OrenLogo } from "@/components/brand/oren-logo";
import { LandingFooter } from "@/components/landing/landing-footer";
import { SiteNav } from "@/components/landing/site-nav";
import { Button } from "@/components/ui";
import { pageMetadata } from "@/lib/seo";
import { CORE, DOWNLOADS, LILAC, PAINTINGS, PAPER, SIGNAL, VALLEY } from "./brand-data";
import { CopySwatch } from "./copy-swatch";

export const metadata: Metadata = pageMetadata({
  title: "Brand kit",
  description: "Oren's logo, colors, type, buttons and voice. Download the mascot and copy any color.",
  path: "/brand",
  socialDescription: "The Oren mascot, palette, type and buttons in one place.",
});

const SECTIONS = [
  ["logo", "Logo"],
  ["color", "Color"],
  ["type", "Type"],
  ["buttons", "Buttons"],
  ["surfaces", "Surfaces"],
  ["imagery", "Imagery"],
  ["voice", "Voice"],
] as const;

const eyebrow = "font-mono text-[10.5px] uppercase tracking-[.1em] text-paper-500";
const panel = "rounded-[20px] bg-white shadow-ring";

function Section({ id, index, title, intro, children }: { id: string; index: number; title: string; intro: string; children: ReactNode }) {
  return <section aria-labelledby={`${id}-heading`} className="scroll-mt-[96px] border-t border-valley-line py-[64px] at-most-767:py-[44px]" id={id}>
    <div className="mb-[32px] grid grid-cols-[minmax(0,1fr)_minmax(0,420px)] items-end gap-x-[48px] gap-y-[12px] at-most-900:grid-cols-1">
      <div>
        <p className={eyebrow}>{String(index).padStart(2, "0")}</p>
        <h2 className="mt-[10px] text-[clamp(1.75rem,3vw,2.5rem)] font-medium leading-[1.05] tracking-[-.05em]" id={`${id}-heading`}>{title}</h2>
      </div>
      <p className="text-pretty text-[15px] leading-[1.6] text-valley-muted">{intro}</p>
    </div>
    {children}
  </section>;
}

function Rule({ ok, children }: { ok: boolean; children: ReactNode }) {
  const Icon = ok ? Check : X;
  return <li className="flex gap-[10px] text-[14px] leading-[1.55] text-paper-700">
    <Icon aria-hidden className={ok ? "mt-[3px] size-[15px] shrink-0 text-brand" : "mt-[3px] size-[15px] shrink-0 text-paper-500"} strokeWidth={2} />
    <span><span className="sr-only">{ok ? "Do: " : "Don't: "}</span>{children}</span>
  </li>;
}

export default function BrandPage() {
  return <div className="relative min-h-screen overflow-x-clip bg-[#f9f9f7] text-valley-ink" id="top">
    <SiteNav />

    <main className="mx-auto max-w-[1280px] px-[48px] at-most-1023:px-[32px] at-most-767:px-[16px]">
      {/* Hero */}
      <section aria-labelledby="brand-heading" className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-x-[48px] gap-y-[28px] pb-[48px] pt-[30px] at-most-900:grid-cols-1 at-most-767:pt-[22px]">
        <div>
          <p className={`${eyebrow} mb-[16px]`}>Brand kit</p>
          <h1 className="text-[clamp(2.5rem,4.6vw,4.25rem)] font-medium leading-[.98] tracking-[-.06em] text-balance" id="brand-heading">A calm valley.<span className="block text-[#69665f]">One lavender accent.</span></h1>
          <p className="mt-[20px] max-w-[520px] text-pretty text-[15px] leading-[1.65] text-[#6c6962]">The mascot, colors, type and buttons that make Oren look like Oren. Download the mark, click any color to copy it.</p>
          <div className="mt-[26px] flex flex-wrap gap-[10px]">
            <Button download="oren-mark.svg" href="/oren-mark.svg" size="xl" variant="primary"><Download aria-hidden className="size-[16px]" strokeWidth={1.5} />Download mascot</Button>
            <Button href="#color" size="xl" variant="secondary">See the palette</Button>
          </div>
        </div>
        <nav aria-label="Brand kit sections" className="w-[260px] at-most-900:w-auto">
          <ol className="grid gap-[2px] at-most-900:flex at-most-900:flex-wrap at-most-900:gap-x-[18px]">
            {SECTIONS.map(([id, label], i) => <li key={id}>
              <a className="group flex min-h-[32px] items-center gap-[12px] text-[14px] text-valley-muted transition-colors hover:text-valley-ink focus-visible:rounded-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" href={`#${id}`}>
                <span className="font-mono text-[10.5px] text-paper-400 group-hover:text-brand">{String(i + 1).padStart(2, "0")}</span>{label}
              </a>
            </li>)}
          </ol>
        </nav>
      </section>

      {/* Logo */}
      <Section id="logo" index={1} intro="The mascot is the logo. A black blob with two pale eyes and a cyan-to-violet rim. Use it as drawn, next to the OREN wordmark or on its own." title="Logo">
        <div className="grid grid-cols-3 gap-[16px] at-most-900:grid-cols-1">
          <figure className={`${panel} flex aspect-[4/3] flex-col items-center justify-center gap-[18px] at-most-900:aspect-[16/9]`}>
            <div className="flex items-center gap-[12px]"><OrenLogo size={48} /><span className="text-[24px] font-semibold tracking-[.16em]">OREN</span></div>
            <figcaption className={eyebrow}>Lockup on paper</figcaption>
          </figure>
          <figure className="flex aspect-[4/3] flex-col items-center justify-center gap-[18px] rounded-[20px] bg-[#0d0d0d] at-most-900:aspect-[16/9]">
            <div className="flex items-center gap-[12px] text-[#ededed]"><OrenLogo size={48} /><span className="text-[24px] font-semibold tracking-[.16em]">OREN</span></div>
            <figcaption className="font-mono text-[10.5px] uppercase tracking-[.1em] text-[#8a8a8a]">Lockup on dark</figcaption>
          </figure>
          <figure className="relative isolate flex aspect-[4/3] flex-col items-center justify-end overflow-hidden rounded-[20px] pb-[22px] at-most-900:aspect-[16/9]">
            <Image alt="" className="-z-1 object-cover object-[60%_55%]" fill sizes="(max-width: 900px) 100vw, 400px" src="/oren-editorial-landscape-hero.webp" />
            <div className="mb-auto mt-[22%]"><OrenLogo size={72} /></div>
            <figcaption className="rounded-full bg-white/70 px-[10px] py-[4px] font-mono text-[10.5px] uppercase tracking-[.1em] text-paper-700 backdrop-blur-sm">Mascot on a painting</figcaption>
          </figure>
        </div>

        <div className="mt-[16px] grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] gap-[16px] at-most-900:grid-cols-1">
          <div className={`${panel} p-[24px]`}>
            <h3 className="text-[15px] font-medium">Downloads</h3>
            <ul className="mt-[14px] divide-y divide-valley-line">
              {DOWNLOADS.map((item) => <li className="flex items-center justify-between gap-[16px] py-[10px]" key={item.href}>
                <span className="text-[14px]">{item.label} <span className="font-mono text-[11.5px] text-paper-500">{item.format}</span></span>
                <a className="inline-flex min-h-[36px] items-center gap-[6px] text-[13.5px] font-medium text-brand-text underline-offset-4 hover:underline focus-visible:rounded-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" download={item.file} href={item.href}>
                  <Download aria-hidden className="size-[14px]" strokeWidth={1.5} />Download
                </a>
              </li>)}
            </ul>
          </div>
          <div className={`${panel} p-[24px]`}>
            <h3 className="text-[15px] font-medium">Using the mascot</h3>
            <ul className="mt-[14px] grid gap-[8px]">
              <Rule ok>Give it room: at least half its width of clear space on every side.</Rule>
              <Rule ok>Let it look toward the headline by moving its eyes.</Rule>
              <Rule ok={false}>Recolor the rim, redraw the shape, or add a mouth, limbs or 3D shading.</Rule>
              <Rule ok={false}>Paint it into a scene. Place the official file on top.</Rule>
              <Rule ok={false}>Use the rim&apos;s cyan or violet as UI colors.</Rule>
            </ul>
          </div>
        </div>
      </Section>

      {/* Color */}
      <Section id="color" index={2} intro="The paintings carry the color. Everything around them stays calm: warm paper, near-black ink, and lavender for small things only. Click a color to copy its hex." title="Color">
        <h3 className={eyebrow}>Core</h3>
        <div className="mt-[12px] grid grid-cols-3 gap-[12px] at-most-640:grid-cols-1">
          {CORE.map((swatch) => <CopySwatch key={swatch.token} swatch={swatch} />)}
        </div>

        <h3 className={`${eyebrow} mt-[36px]`}>Valley · from the paintings</h3>
        <div className="mt-[12px] grid grid-cols-7 gap-[12px] at-most-1023:grid-cols-4 at-most-640:grid-cols-2">
          {VALLEY.map((swatch) => <CopySwatch key={swatch.token} swatch={swatch} />)}
        </div>

        <div className="mt-[36px] grid grid-cols-2 gap-[24px] at-most-1023:grid-cols-1">
          <div>
            <h3 className={eyebrow}>Lilac · the accent</h3>
            <p className="mt-[6px] text-[13px] text-paper-600">600 and 700 for links and text. 50 to 200 for soft fills and lines.</p>
            <div className="mt-[12px] grid grid-cols-5 gap-[8px] at-most-480:grid-cols-3">
              {LILAC.map((swatch) => <CopySwatch compact key={swatch.token} swatch={swatch} />)}
            </div>
          </div>
          <div>
            <h3 className={eyebrow}>Paper · warm neutrals</h3>
            <p className="mt-[6px] text-[13px] text-paper-600">900 to 600 for text. 400 and lighter only for lines and fills.</p>
            <div className="mt-[12px] grid grid-cols-5 gap-[8px] at-most-480:grid-cols-3">
              {PAPER.map((swatch) => <CopySwatch compact key={swatch.token} swatch={swatch} />)}
            </div>
          </div>
        </div>

        <h3 className={`${eyebrow} mt-[36px]`}>Signals</h3>
        <div className="mt-[12px] grid grid-cols-3 gap-[12px] at-most-640:grid-cols-1">
          {SIGNAL.map((swatch) => <CopySwatch key={swatch.token} swatch={swatch} />)}
        </div>

        <ul className={`${panel} mt-[16px] grid grid-cols-2 gap-x-[32px] gap-y-[8px] p-[24px] at-most-767:grid-cols-1`}>
          <Rule ok>Buttons are black. Lavender marks links, badges, focus rings and selected states.</Rule>
          <Rule ok>Green and red only mean a price moved.</Rule>
          <Rule ok={false}>Fill a large area or a main button with lavender.</Rule>
          <Rule ok={false}>Use sky blue. Others in our space own it.</Rule>
        </ul>
      </Section>

      {/* Type */}
      <Section id="type" index={3} intro="Onest for words, Geist for numbers. Headlines are medium weight with tight tracking. The second line of a headline is muted." title="Type">
        <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-[16px] at-most-900:grid-cols-1">
          <div className={`${panel} p-[28px] at-most-640:p-[20px]`}>
            <div className="flex items-baseline justify-between gap-[12px]"><span className={eyebrow}>Onest Variable</span><span className="font-mono text-[11px] text-paper-500">--font-sans</span></div>
            <p className="mt-[20px] text-[clamp(2.25rem,4vw,3.5rem)] font-medium leading-[1] tracking-[-.05em]">Your stock moved.<span className="block text-valley-muted">You&apos;ll know.</span></p>
            <dl className="mt-[28px] grid gap-[14px] border-t border-valley-line pt-[20px]">
              {[
                ["Display", "500 · −0.05em", "text-[28px] font-medium tracking-[-.05em]", "Trade stocks with an agent."],
                ["Body", "400 · 15px / 1.6", "text-[15px] leading-[1.6]", "Review orders in your wallet, or let your agent trade within limits you set."],
                ["Label", "Mono · 10.5px caps", "font-mono text-[10.5px] uppercase tracking-[.1em]", "Updated weekly"],
                ["Wordmark", "600 · +0.16em", "text-[18px] font-semibold tracking-[.16em]", "OREN"],
              ].map(([role, spec, cls, sample]) => <div className="grid grid-cols-[110px_minmax(0,1fr)] items-baseline gap-[16px] at-most-480:grid-cols-1 at-most-480:gap-[4px]" key={role}>
                <dt><span className="block text-[13px] font-medium">{role}</span><span className="font-mono text-[10.5px] text-paper-500">{spec}</span></dt>
                <dd className={`${cls} text-pretty`}>{sample}</dd>
              </div>)}
            </dl>
          </div>
          <div className={`${panel} flex flex-col p-[28px] at-most-640:p-[20px]`}>
            <div className="flex items-baseline justify-between gap-[12px]"><span className={eyebrow}>Geist Variable</span><span className="font-mono text-[11px] text-paper-500">--font-money</span></div>
            <p className="mt-[20px] font-money text-[clamp(2.5rem,4.5vw,4rem)] font-medium tracking-[-.04em] tabular-nums">0123456789</p>
            <p className="mt-[16px] text-[14px] leading-[1.6] text-valley-muted">Prices, amounts and percentages, always with tabular figures so columns line up.</p>
            <div className="mt-auto grid gap-[6px] border-t border-valley-line pt-[20px] font-money text-[15px] tabular-nums">
              <div className="flex justify-between"><span className="text-valley-muted">Up</span><span className="text-positive">+1.11%</span></div>
              <div className="flex justify-between"><span className="text-valley-muted">Down</span><span className="text-negative">−0.88%</span></div>
            </div>
            <p className="mt-[10px] text-[11.5px] text-paper-500">Sample figures, not market data.</p>
          </div>
        </div>
      </Section>

      {/* Buttons */}
      <Section id="buttons" index={4} intro="Quiet and tactile: a hairline ring, a soft shade, a small press. Black for the main action, white for the rest. 10px corners; pills only for round icon buttons." title="Buttons">
        <div className={`${panel} divide-y divide-valley-line`}>
          {([
            ["Primary", "primary", "One per view. The main action."],
            ["Secondary", "secondary", "Everything else that matters."],
            ["Ghost", "ghost", "Toolbars and low-stakes actions."],
            ["Danger", "danger", "Destructive actions only."],
          ] as const).map(([label, variant, note]) => <div className="grid grid-cols-[180px_minmax(0,1fr)] items-center gap-[24px] p-[24px] at-most-767:grid-cols-1 at-most-767:gap-[14px] at-most-640:p-[18px]" key={variant}>
            <div><p className="text-[14px] font-medium">{label}</p><p className="mt-[2px] text-[12.5px] text-paper-600">{note}</p><p className="mt-[4px] font-mono text-[10.5px] text-paper-500">variant=&quot;{variant}&quot;</p></div>
            <div className="flex flex-wrap items-center gap-[12px]">
              <Button size="sm" variant={variant}>Small</Button>
              <Button size="md" variant={variant}>Medium</Button>
              <Button size="xl" variant={variant}>Launch Oren <ArrowRight aria-hidden className="size-[15px]" /></Button>
              <Button disabled size="md" variant={variant}>Disabled</Button>
            </div>
          </div>)}
          <div className="grid grid-cols-[180px_minmax(0,1fr)] items-center gap-[24px] p-[24px] at-most-767:grid-cols-1 at-most-767:gap-[14px] at-most-640:p-[18px]">
            <div><p className="text-[14px] font-medium">Text link</p><p className="mt-[2px] text-[12.5px] text-paper-600">Inline and secondary paths.</p><p className="mt-[4px] font-mono text-[10.5px] text-paper-500">text-brand-text</p></div>
            <a className="inline-flex min-h-[40px] w-fit items-center gap-[6px] text-[13.5px] font-medium text-brand-text underline-offset-4 hover:underline focus-visible:rounded-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" href="#buttons">See every update <ArrowRight aria-hidden size={14} /></a>
          </div>
          <div className="grid grid-cols-[180px_minmax(0,1fr)] items-center gap-[24px] p-[24px] at-most-767:grid-cols-1 at-most-767:gap-[14px] at-most-640:p-[18px]">
            <div><p className="text-[14px] font-medium">Badge</p><p className="mt-[2px] text-[12.5px] text-paper-600">Names a feature or a state.</p></div>
            <div className="flex flex-wrap items-center gap-[10px]">
              <span className="rounded-full border border-brand-line bg-brand-soft px-[10px] py-[4px] text-[12px] font-medium text-brand-text">Price alerts</span>
              <span className="rounded-full border border-valley-line px-[10px] py-[4px] text-[12px] text-paper-600">In development</span>
            </div>
          </div>
        </div>
      </Section>

      {/* Surfaces */}
      <Section id="surfaces" index={5} intro="Lifted surfaces share one warm plum shadow so everything sits in the same light. Use a ring for cards at rest, soft on hover, lift for floating panels." title="Surfaces">
        <div className="grid grid-cols-3 gap-[16px] at-most-767:grid-cols-1">
          {([
            ["Ring", "shadow-ring", "--elev-ring"],
            ["Soft", "shadow-soft", "--elev-soft"],
            ["Lift", "shadow-lift", "--elev-lift"],
          ] as const).map(([name, cls, token]) => <div className={`flex h-[160px] flex-col justify-end rounded-[20px] bg-white p-[20px] ${cls}`} key={name}>
            <p className="text-[15px] font-medium">{name}</p>
            <p className="font-mono text-[11px] text-paper-500">{cls} · {token}</p>
          </div>)}
        </div>
        <div className="mt-[16px] flex flex-wrap items-end gap-[16px]">
          {([["10px", "rounded-[10px]", "Buttons, inputs"], ["14px", "rounded-[14px]", "Chips, small tiles"], ["20px", "rounded-[20px]", "Panels"], ["24px", "rounded-[24px]", "Cards"], ["Full", "rounded-full", "Pills, avatars"]] as const).map(([label, cls, use]) => <div className="flex items-center gap-[12px]" key={label}>
            <span aria-hidden className={`size-[48px] border border-brand-line bg-brand-soft ${cls}`} />
            <span><span className="block text-[13px] font-medium">{label}</span><span className="text-[12px] text-paper-600">{use}</span></span>
          </div>)}
        </div>
      </Section>

      {/* Imagery */}
      <Section id="imagery" index={6} intro="Oren lives in a painted valley at golden hour. Every scene has a pine, a quiet area for text, and no people, text or logos in the painting. Oren is Hebrew for pine." title="Imagery">
        <div className="grid grid-cols-4 gap-[12px] at-most-1023:grid-cols-2">
          {PAINTINGS.map((painting) => <figure key={painting.src}>
            <div className="relative aspect-[4/3] overflow-hidden rounded-[16px] shadow-ring">
              <Image alt={`${painting.name} painting`} className="object-cover" fill sizes="(max-width: 1023px) 50vw, 300px" src={painting.src} />
            </div>
            <figcaption className="mt-[8px] flex items-baseline justify-between gap-[8px] text-[13px]"><span className="font-medium">{painting.name}</span><span className="text-paper-500">{painting.use}</span></figcaption>
          </figure>)}
        </div>
      </Section>

      {/* Voice */}
      <Section id="voice" index={7} intro="Plain words that say what someone can do. A short statement, a short payoff, one body line. No hype and no promises about returns." title="Voice">
        <div className="grid grid-cols-2 gap-[16px] at-most-767:grid-cols-1">
          <div className={`${panel} p-[24px]`}>
            <p className="flex items-center gap-[8px] text-[13px] font-medium text-brand-text"><Check aria-hidden className="size-[15px]" />Write like this</p>
            <p className="mt-[16px] text-[22px] font-medium leading-[1.15] tracking-[-.04em]">Your stock moved.<span className="block text-valley-muted">You&apos;ll know.</span></p>
            <p className="mt-[10px] text-[14px] leading-[1.6] text-paper-700">Price alerts are open to everyone. Turn them on in Preferences.</p>
          </div>
          <div className={`${panel} p-[24px]`}>
            <p className="flex items-center gap-[8px] text-[13px] font-medium text-paper-600"><X aria-hidden className="size-[15px]" />Not like this</p>
            <p className="mt-[16px] text-[22px] font-medium leading-[1.15] tracking-[-.04em] text-paper-400 line-through decoration-paper-300">Unlock the future of seamless, instant trading.</p>
            <p className="mt-[10px] text-[14px] leading-[1.6] text-paper-600">Hype words, speed claims and em dashes. Never promise returns or the best price.</p>
          </div>
        </div>
        <ul className="mt-[16px] grid grid-cols-2 gap-x-[24px] gap-y-[8px] rounded-[20px] bg-white p-[24px] shadow-ring at-most-767:grid-cols-1">
          <Rule ok>Lead with the headline. A section is two lines and its content.</Rule>
          <Rule ok>Show it with a painting, a diagram or real UI instead of a paragraph.</Rule>
          <Rule ok={false}>Put eyebrow labels like &ldquo;How it works&rdquo; or &ldquo;Setup&rdquo; above a headline.</Rule>
          <Rule ok={false}>Add caption lines inside art, or paragraphs inside cards.</Rule>
        </ul>
      </Section>

      <section aria-labelledby="brand-contact" className="mb-[100px] mt-[8px] flex flex-wrap items-center justify-between gap-[20px] rounded-[24px] bg-[#fdfcfa] px-[26px] py-[22px] shadow-ring at-most-767:mb-[64px]">
        <div className="flex items-center gap-[14px]">
          <OrenLogo size={40} />
          <div>
            <h2 className="text-[16px] font-medium tracking-[-.02em]" id="brand-contact">Writing about Oren?</h2>
            <p className="mt-[2px] text-[13.5px] text-valley-muted">Ask us for anything you can&apos;t find here.</p>
          </div>
        </div>
        <a className="inline-flex min-h-[40px] items-center gap-[6px] text-[13.5px] font-medium text-brand-text underline-offset-4 hover:underline" href="https://x.com/orenfinance_" rel="noopener noreferrer" target="_blank">Message us on X <ArrowRight aria-hidden size={14} /><span className="sr-only"> (opens in a new tab)</span></a>
      </section>
    </main>

    <LandingFooter />
  </div>;
}
