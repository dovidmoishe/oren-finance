import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, renderHook, type RenderOptions } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import en from "@/i18n/messages/en.json";

/** A fresh cache per test with the app's no-retry defaults, so failures show at once. */
export function testQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
}

function wrapper(client: QueryClient) {
  return function Providers({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC" onError={() => {}}>
          {children}
        </NextIntlClientProvider>
      </QueryClientProvider>
    );
  };
}

/** Renders with the English catalog and a test query cache. */
export function renderWithProviders(ui: React.ReactElement, { client = testQueryClient(), ...options }: RenderOptions & { client?: QueryClient } = {}) {
  return { client, ...render(ui, { wrapper: wrapper(client), ...options }) };
}

export function renderHookWithProviders<Result, Props>(
  hook: (props: Props) => Result,
  { client = testQueryClient(), initialProps }: { client?: QueryClient; initialProps?: Props } = {},
) {
  return { client, ...renderHook(hook, { wrapper: wrapper(client), initialProps }) };
}
