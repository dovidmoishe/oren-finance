"use client";

import {
  ChevronLeft as ChevronLeftIcon,
  Menu as MenuIcon,
  PanelLeftClose as PanelLeftCloseIcon,
  PanelLeftOpen as PanelLeftOpenIcon,
  Search as SearchIcon,
  type LucideIcon,
} from "lucide-react";
import { InterfaceIcon } from "@/components/ui/interface-icon";

import { LazyMotion } from "framer-motion";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { memo, useCallback, useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { useStrategyAccessQuery } from "@/hooks/queries/strategies";
import { OrenLogo } from "@/components/brand/oren-logo";
import { ThemeMenu } from "@/components/theme/theme-menu";
import { PendingApprovalNotice } from "@/components/trading/pending-approval-notice";
import { cn } from "@/components/ui";
import { useT, type MessageKey } from "@/i18n/i18n";
import { useAgentStore } from "@/store/agent-store";
import { useWalletStore } from "@/store/wallet-store";
import { AccountMenu } from "./account-menu";
import { AppSearch } from "./app-search";
import { WrappedButton } from "@/components/wrapped/wrapped-button";
import { AGENTS_HOME } from "@/lib/agent-routes";
import { NavigationLink } from "./navigation-link";
import type { NavigationIconName } from "./AnimatedIcons";
import { CopilotResizeHandle, MAX_COPILOT_WIDTH, MIN_COPILOT_WIDTH } from "./copilot-resize-handle";

const AgentPanel = dynamic(() => import("@/components/agent/agent-panel").then((mod) => mod.AgentPanel), { ssr: false });
// Sidebar icon animation arrives after the shell paints; icons render still until then.
const loadMotionFeatures = () => import("./motion-features").then((mod) => mod.default);
const DepositModal = dynamic(() => import("@/components/portfolio/deposit-dashboard").then((mod) => mod.DepositModal), { ssr: false });

// Remember the first opening so closing the panel preserves drafts and review
// state, while never-opened mobile panels do not download their heavy UI.
function AgentPanelLoader({ open, controlsContainer }: { open: boolean; controlsContainer: HTMLElement | null }) {
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  return opened ? <AgentPanel controlsContainer={controlsContainer} /> : null;
}

// A detail route changes the pathname while the active sidebar section stays the same.
const StableNavigationLink = memo(NavigationLink);

const portfolio = { href: "/app", label: "nav.portfolio", icon: "portfolio" } as const;
const markets = { href: "/app/markets", label: "nav.markets", icon: "markets" } as const;
const settings = { href: "/app/settings", label: "nav.settings", icon: "settings" } as const;
type NavigationItem = { href: string; label: MessageKey; icon: NavigationIconName };
/** The sidebar groups pages under short labels, like "Invest" and "Earn". */
const navigationGroups: { label: MessageKey; items: NavigationItem[] }[] = [
  {
    label: "nav.sectionInvest",
    items: [
      portfolio,
      markets,
      { href: "/app/explore", label: "news.nav", icon: "explore" },
      { href: "/app/calendar", label: "calendar.title", icon: "calendar" },
    ],
  },
  {
    label: "nav.sectionEarn",
    items: [
      { href: "/app/vault", label: "nav.vault", icon: "vault" },
      { href: "/app/leaderboard", label: "nav.leaderboard", icon: "leaderboard" },
    ],
  },
];
/** Agents: shown in the Invest group only to accounts the API lets use strategies; the waitlist link takes its place for everyone else. */
const strategiesItem: NavigationItem = { href: AGENTS_HOME, label: "strategies.title", icon: "autonomous" };

function withStrategies(groups: typeof navigationGroups) {
  return groups.map((group, index) => (index === 0 ? { ...group, items: [...group.items, strategiesItem] } : group));
}

const headerButton = "inline-flex h-10 shrink-0 items-center justify-center rounded-full text-muted hover:bg-panel-subtle hover:text-foreground focus-visible:outline-2 focus-visible:outline-focus pointer-coarse:h-11";
const iconButton = cn(headerButton, "w-10 lg:border lg:border-border pointer-coarse:w-11");

function Icon({ icon, size = 18 }: { icon: LucideIcon; size?: number }) {
  return <InterfaceIcon aria-hidden="true" className="shrink-0" icon={icon} size={size} strokeWidth={1.5} />;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const auth = useOrenAuth();
  const { depositOpen } = auth;
  const strategyAccess = useStrategyAccessQuery(auth.authenticated ? auth.userId : undefined, auth.getAccessToken);
  const showStrategies = strategyAccess.data?.enabled === true;
  const groups = showStrategies ? withStrategies(navigationGroups) : navigationGroups;
  const navigation = groups.flatMap(({ items }) => items);
  const pathname = usePathname();
  const t = useT();
  const agentOpen = useAgentStore((state) => state.panelOpen && state.hydrated);
  const agentExpanded = useAgentStore((state) => state.expanded);
  const setPanelOpen = useAgentStore((state) => state.setPanelOpen);
  const initializeAgent = useAgentStore((state) => state.initialize);
  const walletAddress = useWalletStore((state) => state.address);
  useEffect(() => { void initializeAgent(walletAddress); }, [initializeAgent, walletAddress]);
  const [collapsed, setCollapsed] = useState(false);
  const [agentControls, setAgentControls] = useState<HTMLDivElement | null>(null);
  const [copilotWidth, setCopilotWidth] = useState(320);
  const [maxCopilotWidth, setMaxCopilotWidth] = useState(MAX_COPILOT_WIDTH);
  const [resizing, setResizing] = useState(false);
  const shell = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  const mobileMenu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const search = useRef<HTMLDialogElement>(null);
  const active = pathname === "/app" || pathname === "/app/portfolio" || pathname === "/app/overview"
    ? portfolio
    : pathname.startsWith("/app/stocks/")
      ? markets
      : [...navigation.slice(1), settings].find(({ href }) => pathname === href || pathname.startsWith(href + "/"));
  const title = active ? t(active.label) : "Oren";

  useEffect(() => {
    const element = header.current;
    if (!element) return;
    const updateHeaderBottom = () => {
      shell.current?.style.setProperty("--app-header-bottom", element.getBoundingClientRect().bottom + "px");
    };
    const observer = new ResizeObserver(updateHeaderBottom);
    observer.observe(element);
    window.addEventListener("scroll", updateHeaderBottom, { passive: true });
    window.addEventListener("resize", updateHeaderBottom);
    updateHeaderBottom();
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", updateHeaderBottom);
      window.removeEventListener("resize", updateHeaderBottom);
    };
  }, []);

  useEffect(() => {
    const layout = shell.current;
    const navigation = sidebar.current;
    if (!layout || !navigation) return;

    const observer = new ResizeObserver(() => {
      if (!navigation.offsetWidth) return;
      const { paddingLeft, paddingRight } = getComputedStyle(layout);
      const available = layout.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight) - navigation.offsetWidth - 432;
      setMaxCopilotWidth(Math.max(MIN_COPILOT_WIDTH, Math.min(MAX_COPILOT_WIDTH, available)));
    });
    observer.observe(layout);
    observer.observe(navigation);
    return () => observer.disconnect();
  }, []);

  const width = Math.min(copilotWidth, maxCopilotWidth);
  const docked = agentOpen && !agentExpanded;

  const onNavigate = useCallback(() => {
    mobileMenu.current?.hidePopover();
    if (!window.matchMedia("(min-width: 1024px)").matches) setPanelOpen(false);
  }, [setPanelOpen]);

  function navigationLink(item: NavigationItem, compact = false, highlightId?: string) {
    return (
      <StableNavigationLink
        active={item.href === active?.href}
        compact={compact}
        highlightId={highlightId}
        href={item.href}
        icon={item.icon}
        key={item.href}
        label={t(item.label)}
        onNavigate={onNavigate}
      />
    );
  }

  /** Autonomous trading is in testing; this opens the waitlist page on the site. */
  function autonomousLink(compact = false) {
    return (
      <NavigationLink
        active={false}
        badge={t("nav.waitlist")}
        compact={compact}
        href="/autonomous"
        icon="autonomous"
        label={t("nav.autonomous")}
        onNavigate={() => mobileMenu.current?.hidePopover()}
      />
    );
  }

  const onPortfolio = active === portfolio;

  return (
    <LazyMotion features={loadMotionFeatures}>
    {/* Desktop: the sidebar and page are separate surfaces floating on a warm canvas.
        The header sits in a canvas strip so scrolled content never shows above it. */}
    <div ref={shell} style={{ "--copilot-preferred-width": width + "px" } as CSSProperties} className={cn(
      "mx-auto min-h-dvh overflow-x-clip bg-panel text-foreground [&_h2]:font-medium [&_h2]:tracking-[-0.025em] [&_h3]:font-medium [&_h3]:tracking-[-0.015em] lg:grid lg:grid-cols-[var(--nav-width)_minmax(0,1fr)_var(--copilot-width)] lg:grid-rows-[var(--shell-header)_1fr] lg:bg-canvas lg:pe-3 lg:pb-3 lg:[--app-shell-inset:0px] lg:[--shell-header:calc(var(--app-nav-height)+1.75rem)] motion-reduce:transition-none [--app-header-bottom:calc(var(--app-nav-height)+var(--app-shell-inset,0px))]",
      collapsed ? "lg:[--nav-width:5.5rem]" : "lg:[--nav-width:15rem] xl:[--nav-width:16rem]",
      agentOpen && agentExpanded ? "lg:[--copilot-width:1fr]" : docked ? "lg:[--copilot-width:var(--copilot-preferred-width)]" : "lg:[--copilot-width:0rem]",
      resizing ? "select-none lg:transition-none" : cn(
        "lg:[transition:grid-template-columns_var(--panel-close-dur)_var(--panel-ease)]",
        docked && "lg:[transition-duration:var(--panel-open-dur)]",
      ),
    )}>
      <a className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-panel focus:p-3" href="#app-content">{t("nav.skipToContent")}</a>
      <aside ref={sidebar} className="sticky top-3 m-3 hidden h-[calc(100dvh-1.5rem)] min-h-0 flex-col self-start rounded-[20px] bg-sidebar px-3 pb-3 shadow-ring lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:flex">
        <div className={cn("flex h-16 shrink-0 items-center", collapsed ? "justify-center" : "justify-between ps-2")}>
          {collapsed ? null : (
            <Link className="flex items-center gap-2.5 font-display text-[1.25rem] font-semibold tracking-[-0.02em]" href="/app">
              <OrenLogo className="shrink-0" size={30} />
              Oren
            </Link>
          )}
          <button aria-expanded={!collapsed} aria-label={t(collapsed ? "nav.expandSidebar" : "nav.collapseSidebar")} className={cn(headerButton, "size-8 hover:bg-nav-pill")} onClick={() => setCollapsed(!collapsed)} title={t(collapsed ? "nav.expandSidebar" : "nav.collapseSidebar")} type="button">
            <Icon icon={collapsed ? PanelLeftOpenIcon : PanelLeftCloseIcon} size={17} />
          </button>
        </div>
        <button aria-haspopup="dialog" aria-label={t("markets.searchLabel")} className={cn(
          "mt-2 mb-4 flex min-h-10 items-center gap-2.5 rounded-xl bg-nav-pill text-start text-sm text-muted shadow-ring hover:text-foreground focus-visible:outline-2 focus-visible:outline-focus pointer-coarse:min-h-11",
          collapsed ? "mx-auto size-11 justify-center" : "px-3",
        )} onClick={() => search.current?.showModal()} title={t("markets.searchLabel")} type="button">
          <Icon icon={SearchIcon} size={16} />
          {!collapsed && <><span className="flex-1">{t("nav.search")}</span><kbd className="rounded-md bg-panel-subtle px-1.5 font-mono text-xs">/</kbd></>}
        </button>
        {/* Wrapped season: the year in review gets the one shiny spot in the sidebar. */}
        <WrappedButton
          className={cn("mb-4 [--wrapped-fill:var(--color-sidebar)]", collapsed ? "mx-auto" : "h-10 w-full justify-start px-3 text-sm")}
          compact={collapsed}
          label={t("nav.wrapped")}
        />
        <nav aria-label={t("nav.navigation")} className="-mx-1 flex min-h-0 flex-1 flex-col overflow-y-auto px-1 py-0.5">
          {groups.map((group, index) => (
            <div className={cn("flex flex-col gap-1", index > 0 && (collapsed ? "mt-3 border-t border-border pt-3" : "mt-5"))} key={group.label}>
              {collapsed ? null : <p className="mb-1 px-3 text-[11px] font-medium uppercase tracking-[0.08em] text-muted-2">{t(group.label)}</p>}
              {group.items.map((item) => navigationLink(item, collapsed, "sidebar-highlight"))}
            </div>
          ))}
          <div className="mt-auto flex flex-col gap-1 pt-4">
            {showStrategies ? null : collapsed ? autonomousLink(true) : <AutonomousCard />}
            {navigationLink(settings, collapsed, "sidebar-highlight")}
          </div>
        </nav>
      </aside>

      <div className="min-h-dvh min-w-0 bg-panel lg:contents">
        <header ref={header} className={cn(
          "sticky top-0 z-30 flex min-h-[var(--app-nav-height)] border-b border-border/70 bg-panel lg:border-0 lg:bg-canvas lg:pt-3 lg:col-start-2 lg:row-start-1",
          agentOpen && agentExpanded && "lg:col-span-2",
        )}>
          <div className="flex min-w-0 flex-1 items-center gap-1.5 px-2.5 sm:gap-2.5 sm:px-5 lg:rounded-t-[20px] lg:bg-panel lg:px-8 lg:pt-2">
            <button aria-label={t("nav.navigation")} className={cn(iconButton, "lg:hidden")} popoverTarget={menuId} type="button"><Icon icon={MenuIcon} size={20} /></button>
            <div className="fixed inset-x-2 top-[var(--app-header-bottom)] bottom-auto m-0 max-h-[calc(100dvh-var(--app-nav-height)-1rem)] overflow-y-auto rounded-xl border border-border bg-panel p-2 text-foreground shadow-xl lg:hidden" id={menuId} popover="auto" ref={mobileMenu}>
              <nav aria-label={t("nav.navigation")} className="grid gap-1">
                <WrappedButton
                  className="mb-1 h-11 w-full justify-start px-3 text-sm [--wrapped-fill:var(--color-panel)]"
                  label={t("nav.wrapped")}
                  onNavigate={() => mobileMenu.current?.hidePopover()}
                />
                {navigation.map((item) => navigationLink(item))}
                <div className="mt-1 border-t border-border pt-1">{showStrategies ? null : autonomousLink()}{navigationLink(settings)}</div>
              </nav>
            </div>
            <div className="min-w-0 flex-1">
              {/* A stock page carries its own large title, so the header offers the way back instead. */}
              {pathname.startsWith("/app/stocks/")
                ? <Link className="group inline-flex items-center gap-1 rounded-full py-1 pe-2 font-display text-[1.125rem] font-medium tracking-[-0.03em] text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-focus" href={markets.href}>
                    <ChevronLeftIcon aria-hidden="true" className="transition-transform duration-200 group-hover:-translate-x-0.5" size={20} strokeWidth={1.5} />
                    {title}
                  </Link>
                : onPortfolio || pathname === markets.href
                ? <h1 className="truncate font-display text-[1.125rem] font-medium tracking-[-0.03em] lg:text-[1.625rem]">{title}</h1>
                : <span className="block truncate font-display text-[1.125rem] font-medium tracking-[-0.03em] lg:text-[1.625rem]">{title}</span>}
              {onPortfolio ? <p className="hidden truncate text-sm text-muted lg:block">{t("portfolio.subtitle")}</p> : null}
            </div>
            <div aria-label={t("nav.yourAccount")} className="flex min-w-0 items-center gap-0.5 sm:gap-2">
              <WrappedButton className="size-9 [--wrapped-fill:var(--color-panel)] lg:hidden" compact label={t("nav.wrapped")} />
                            <button aria-haspopup="dialog" aria-label={t("markets.searchLabel")} className={cn(iconButton, "lg:hidden")} onClick={() => search.current?.showModal()} type="button"><Icon icon={SearchIcon} /></button>
              <div className={cn("flex items-center", agentOpen && "max-lg:hidden")}><ThemeMenu /></div>
              <div hidden={!agentOpen} inert={!agentOpen} ref={setAgentControls} />
              {!agentOpen ? <button
                aria-controls="oren-agent-panel"
                aria-expanded={agentOpen}
                aria-label={t(agentOpen ? "agent.close" : "agent.ask")}
                className={cn(headerButton, "gap-1.5 whitespace-nowrap border border-brand-line bg-brand-soft max-sm:w-10 sm:px-3 pointer-coarse:max-sm:w-11", agentOpen && "border-foreground/25 bg-panel-subtle text-foreground")}
                id="oren-agent-launcher"
                onClick={() => setPanelOpen(!agentOpen)}
                title={t(agentOpen ? "agent.close" : "agent.ask")}
                type="button"
              >
                <OrenLogo size={24} />
                <span className="hidden text-xs font-semibold sm:inline">{t("agent.ask")}</span>
              </button> : null}
              <AccountMenu />
            </div>
          </div>
        </header>
        <main
          className={cn(
            "@container min-w-0 bg-panel px-3 pb-8 pt-3 sm:px-6 sm:pt-6 lg:col-start-2 lg:row-start-2 lg:min-h-[calc(100dvh-var(--shell-header)-0.75rem)] lg:rounded-b-[20px] lg:px-8 lg:pt-6",
            agentOpen && "max-lg:invisible",
            agentOpen && agentExpanded && "lg:hidden",
          )}
          id="app-content"
          tabIndex={-1}
        >
          <PendingApprovalNotice key={pathname} />
          {children}
        </main>
      </div>
      <div className={cn(
        "contents lg:sticky lg:block lg:min-w-0 lg:self-start lg:overflow-hidden",
        agentExpanded
          ? "lg:col-span-2 lg:col-start-2 lg:row-start-2 lg:top-[var(--shell-header)] lg:h-[calc(100dvh-var(--shell-header)-0.75rem)] lg:rounded-b-[20px] lg:bg-panel"
          : "lg:col-start-3 lg:row-span-2 lg:row-start-1",
        docked && "lg:top-3 lg:mt-3 lg:ms-3 lg:h-[calc(100dvh-1.5rem)] lg:rounded-[20px] lg:bg-panel lg:shadow-ring",
      )}>
        {docked && <CopilotResizeHandle
          maxWidth={maxCopilotWidth}
          onDragChange={setResizing}
          onResize={(next) => setCopilotWidth(Math.max(MIN_COPILOT_WIDTH, Math.min(maxCopilotWidth, next)))}
          width={width}
        />}
        <AgentPanelLoader controlsContainer={agentControls} open={agentOpen} />
      </div>
      <AppSearch dialog={search} />
      {depositOpen ? <DepositModal /> : null}
    </div>
    </LazyMotion>
  );
}

/** The sidebar's one promotion: autonomous trading is in testing, so it links to the waitlist page. */
function AutonomousCard() {
  const t = useT();
  return (
    <div className="mb-2 overflow-hidden rounded-[20px] bg-nav-pill shadow-ring">
      <div aria-hidden="true" className="relative h-16">
        <Image alt="" className="object-cover object-[center_60%]" fill sizes="240px" src="/oren-editorial-landscape-hero.webp" />
        <span className="absolute inset-x-0 bottom-0 h-2/3 bg-linear-to-b from-transparent to-nav-pill" />
      </div>
      <div className="-mt-4 px-4 pb-4">
        <span className="relative grid size-9 place-items-center rounded-full bg-nav-pill shadow-ring"><OrenLogo size={24} /></span>
        <p className="mt-3 text-sm font-medium tracking-[-0.01em]">{t("nav.autonomousTitle")}</p>
        <p className="mt-1 text-xs leading-5 text-muted">{t("nav.autonomousBody")}</p>
        <Link className="mt-3 flex min-h-9 items-center justify-center rounded-[10px] bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" href="/autonomous">
          {t("nav.joinWaitlist")}
        </Link>
      </div>
    </div>
  );
}
