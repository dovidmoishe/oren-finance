import { headers } from "next/headers";
import { themeBootScript } from "@/components/theme/theme-script";
import { CookieConsentGate } from "@/components/consent/cookie-consent";
import { consentBootScript } from "@/lib/consent";
import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from "next-intl";
import "@fontsource-variable/geist";
import "@fontsource-variable/onest";
import "./globals.css";
import { ChunkLoadRecoveryGate } from "@/components/chunk-load-recovery";
import { PreviewBanner } from "@/components/preview-banner";
import { PerformanceReporter } from "@/components/performance-reporter";
import { rootMessages } from "@/i18n/root-messages";
import { IntlErrorProvider } from "@/i18n/intl-error";
import { LocaleSync } from "@/i18n/locale-sync";
import { DEFAULT_LOCALE } from "@/i18n/locales";
import { GrowthCollector } from "@/components/growth/growth-collector";
import { QueryProvider } from "./query-provider";
import { DEFAULT_DESCRIPTION, HOME_TITLE, SITE_NAME, SITE_URL, TITLE_TEMPLATE, X_HANDLE, siteRobots } from "@/lib/seo";
import { appleWebApp, THEME_COLOR } from "./manifest";

// Defaults only. No canonical or og:url here: every page would inherit them.
// No og:title either, so each page's own title fills its social cards.
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: HOME_TITLE, template: TITLE_TEMPLATE },
  description: DEFAULT_DESCRIPTION,
  applicationName: SITE_NAME,
  appleWebApp,
  // Next 16's appleWebApp.capable writes mobile-web-app-capable.
  // Older iOS still reads the Apple-prefixed name for standalone home screen mode.
  other: { "apple-mobile-web-app-capable": "yes" },
  openGraph: { siteName: SITE_NAME, locale: "en_US", type: "website" },
  twitter: { card: "summary_large_image", site: X_HANDLE },
  robots: siteRobots(),
};

export const viewport: Viewport = { themeColor: THEME_COLOR };

// English, with no cookies() or headers(), so marketing pages can stay static.
// /app, /connect and /settings replace this provider with the cookie locale.
export default async function RootLayout({ children }: LayoutProps<"/">) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html
      lang="en"
      dir="ltr"
      className="h-full antialiased"
      suppressHydrationWarning
    >
      <head><script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeBootScript + consentBootScript }} /></head>
      <body className="min-h-full bg-background text-foreground font-sans selection:bg-primary selection:text-primary-foreground">
        <NextIntlClientProvider locale={DEFAULT_LOCALE} messages={rootMessages} timeZone="UTC">
          <IntlErrorProvider>
            <QueryProvider>
              <LocaleSync />
              <PreviewBanner />
              <CookieConsentGate />
              <GrowthCollector />
              <PerformanceReporter />
              <ChunkLoadRecoveryGate />
              {children}
            </QueryProvider>
          </IntlErrorProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
