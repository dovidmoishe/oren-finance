"use client";

import type { ReactNode } from "react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { EmptyState, LoadingState } from "@/components/ui";
import { useStrategyAccessQuery } from "@/hooks/queries/strategies";
import { useT } from "@/i18n/i18n";

/**
 * Strategy pages show only to users the API lets in: everyone once strategies
 * launch, a listed tester before that. Signed-out visitors see the page's own
 * sign-in prompt. The API refuses the routes either way; this keeps the page honest.
 */
export function StrategyAccessGate({ children }: { children: ReactNode }) {
  const t = useT();
  const auth = useOrenAuth();
  const access = useStrategyAccessQuery(auth.authenticated ? auth.userId : undefined, auth.getAccessToken);
  if (!auth.ready) return <LoadingState />;
  if (!auth.authenticated) return children;
  if (access.isPending) return <LoadingState />;
  if (access.data && !access.data.enabled)
    return <EmptyState title={t("strategies.unavailableTitle")} description={t("strategies.unavailableDescription")} />;
  return children;
}
