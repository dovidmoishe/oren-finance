"use client";

import { useEffect } from "react";
import { RouteErrorPage, useRouteErrorCopy } from "@/components/errors";

export default function TerminalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const copy = useRouteErrorCopy();
  useEffect(() => {
    console.error(error);
  }, [error]);

  return <RouteErrorPage copy={copy} embedded reset={reset} />;
}
