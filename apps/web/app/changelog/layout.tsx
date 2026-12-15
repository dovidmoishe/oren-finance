import { LandingFooter } from '@/components/landing/landing-footer';
import { SiteNav } from '@/components/landing/site-nav';
import { previewDrafts } from '@/content/changelog';

export default function ChangelogLayout({ children }: { children: React.ReactNode }) {
  return <div className="relative min-h-screen overflow-x-clip bg-paper-50 text-valley-ink" id="top">
    <SiteNav current="/changelog" />
    <main className="relative mx-auto max-w-[1280px] px-[48px] pb-[96px] at-most-1023:px-[32px] at-most-767:px-[16px] at-most-767:pb-[64px]">
      {previewDrafts && <aside className="my-[20px] rounded-[12px] bg-brand-soft px-[18px] py-[14px] text-[13px] text-brand-text ring-1 ring-brand-line">Local draft preview. Unpublished entries are visible only in this development server.</aside>}
      {children}
    </main>
    <LandingFooter />
  </div>;
}
