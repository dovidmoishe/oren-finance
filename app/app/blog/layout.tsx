import { LandingFooter } from "@/components/landing/landing-footer";
import { SiteNav } from "@/components/landing/site-nav";

export default function BlogLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-paper-50 text-valley-ink" id="top">
      <SiteNav />
      <main className="mx-auto max-w-[1280px] px-5 pb-16 pt-8 sm:px-10 sm:pb-24 sm:pt-12 lg:px-12">{children}</main>
      <LandingFooter />
    </div>
  );
}
