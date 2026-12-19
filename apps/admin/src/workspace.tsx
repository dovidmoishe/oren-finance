import { iconButton } from "./control-styles";
import { useEffect, useRef, useState } from "react";
import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { LogOut, Menu, X } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { AnimatedSidebarIcon } from "@oren/animated-icons";
import { post } from "./api";
import { AuthScreen } from "./auth";
import { hasPermission } from "./model";
import { navigation, pageTitle, type NavItem } from "./navigation";
import { useAuth } from "./state";
import { ThemeControl } from "./theme-control";
import { Icon, Loading } from "./ui";

const MotionLink = motion.create(Link);
const narrow = "(max-width: 860px)";

export function Workspace() {
  const reducedMotion = useReducedMotion();
  const { session, loading, clear } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(() => window.matchMedia(narrow).matches);
  const closeRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const [logoutError, setLogoutError] = useState("");
  const [loggingOut, setLoggingOut] = useState(false);
  const path = useRouterState({ select: (state) => state.location.pathname });
  useEffect(() => {
    const media = window.matchMedia(narrow);
    const change = () => {
      setIsMobile(media.matches);
      if (!media.matches) setMobileOpen(false);
    };
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  useEffect(() => {
    if (mobileOpen) closeRef.current?.focus();
    else if (wasOpen.current) menuRef.current?.focus();
    wasOpen.current = mobileOpen;
  }, [mobileOpen]);
  useEffect(() => {
    setMobileOpen(false);
  }, [path]);
  useEffect(() => {
    document.title = `${pageTitle(path)} · Oren Admin`;
  }, [path]);
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);
  if (loading) return <Loading label="Loading workspace…" />;
  if (!session) return <AuthScreen />;
  if (session.mustChangePassword) return <AuthScreen changing />;
  const permitted = (item: NavItem) =>
    item.permission === "self"
      ? true
      : item.permission === "master"
        ? session.isMaster
        : hasPermission(session, item.permission);
  async function logout() {
    setLoggingOut(true);
    setLogoutError("");
    try {
      await post("auth/session/logout");
      clear();
    } catch {
      setLogoutError("Sign out failed. Please try again.");
    } finally {
      setLoggingOut(false);
    }
  }
  const brand = (
    <Link to="/" className="flex items-center gap-2.5">
      <img src="/oren-mark.svg" alt="" className="size-7" />
      <span className="text-[19px] font-semibold tracking-[-0.03em]">Oren</span>
      <span className="text-[15px] text-muted">Admin</span>
    </Link>
  );
  return (
    <div className="min-h-dvh bg-canvas min-[861px]:grid min-[861px]:grid-cols-[256px_minmax(0,1fr)]">
      <a
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
        href="#main"
      >
        Skip to content
      </a>
      {mobileOpen && (
        <button
          className="fixed inset-0 z-20 cursor-pointer bg-black/40 min-[861px]:hidden"
          aria-hidden="true"
          tabIndex={-1}
          onClick={() => setMobileOpen(false)}
        />
      )}
      <aside
        inert={isMobile && !mobileOpen}
        className={`z-30 flex flex-col rounded-[20px] bg-sidebar px-3 pb-3 shadow-ring min-[861px]:sticky min-[861px]:top-3 min-[861px]:m-3 min-[861px]:mr-0 min-[861px]:h-[calc(100dvh-1.5rem)] mobile:fixed mobile:inset-y-2 mobile:left-2 mobile:w-[280px] mobile:shadow-pop motion-safe:transition-transform ${mobileOpen ? "" : "mobile:-translate-x-[calc(100%+1rem)]"}`}
      >
        <div className="flex h-16 shrink-0 items-center gap-2 px-2">
          {brand}
          <button
            ref={closeRef}
            className={`${iconButton} ml-auto min-[861px]:hidden`}
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
          >
            <Icon icon={X} />
          </button>
        </div>
        <nav aria-label="Admin navigation" className="-mx-1 flex-1 overflow-y-auto px-1 pb-4">
          {navigation.map((section) => {
            const items = section.items.filter(permitted);
            if (items.length === 0) return null;
            return (
              <div className="mt-5 first:mt-1" key={section.label}>
                <p className="mb-1 px-3 text-[13px] text-muted">{section.label}</p>
                <div className="grid gap-0.5">
                  {items.map((item) => {
                    const active = path === item.to;
                    return (
                      <MotionLink
                        initial="rest"
                        animate="rest"
                        whileHover={reducedMotion ? undefined : "hover"}
                        whileFocus={reducedMotion ? undefined : "hover"}
                        key={item.to}
                        to={item.to}
                        onClick={() => setMobileOpen(false)}
                        className={`flex h-9 items-center gap-3 rounded-full px-3 text-[14px] transition-colors pointer-coarse:h-11 ${active ? "bg-nav-pill font-medium text-foreground shadow-ring" : "text-muted hover:bg-nav-pill/60 hover:text-foreground"}`}
                        aria-current={active ? "page" : undefined}
                      >
                        <AnimatedSidebarIcon icon={item.icon} size={18} />
                        <span>{item.label}</span>
                      </MotionLink>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>
        <div className="grid shrink-0 gap-3 border-t border-border px-1 pt-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-nav-pill text-[13px] font-medium shadow-ring">
              {session.email.slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium" title={session.email}>
                {session.email}
              </p>
              <p className="text-[13px] text-muted">
                {session.isMaster ? "Master admin" : "Admin"}
              </p>
            </div>
            <button
              className={iconButton}
              aria-label="Sign out"
              title="Sign out"
              disabled={loggingOut}
              onClick={() => void logout()}
            >
              <Icon icon={LogOut} size={17} />
            </button>
          </div>
          <ThemeControl />
          {logoutError && (
            <p className="text-[13px] text-error" role="alert">
              {logoutError}
            </p>
          )}
        </div>
      </aside>
      <div className="min-w-0 min-[861px]:p-3" inert={isMobile && mobileOpen}>
        <header className="sticky top-0 z-10 flex h-14 items-center gap-2 bg-canvas/95 px-3 min-[861px]:hidden">
          <button
            className={iconButton}
            ref={menuRef}
            aria-label="Open navigation"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen(true)}
          >
            <Icon icon={Menu} />
          </button>
          {brand}
          {import.meta.env.DEV && session.preview && (
            <span className="ml-auto text-[13px] text-warning">Sample data</span>
          )}
        </header>
        <main
          id="main"
          tabIndex={-1}
          className="min-h-[calc(100dvh-1.5rem)] rounded-[20px] bg-surface shadow-ring outline-none mobile:min-h-[calc(100dvh-3.5rem)] mobile:rounded-b-none"
        >
          {import.meta.env.DEV && session.preview && (
            <p className="rounded-t-[20px] border-b border-border px-8 py-2 text-[13px] text-warning mobile:hidden">
              Sample data from the local fixture
            </p>
          )}
          <div className="mx-auto grid w-full max-w-[1280px] gap-4 px-8 pt-8 pb-12 mobile:px-4 mobile:pt-5 [&>*]:min-w-0">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
