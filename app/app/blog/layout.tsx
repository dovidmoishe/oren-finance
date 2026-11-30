import { LandingFooter } from "@/components/landing/landing-footer";
import { SiteNav } from "@/components/landing/site-nav";

export default function BlogLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-paper-50 text-valley-ink" id="top">
      <SiteNav />
      <main className="mx-auto max-w-5xl px-5 py-12 sm:px-10 sm:py-20">{children}</main>
      <LandingFooter />
    </div>
  );
}
