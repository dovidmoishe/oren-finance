"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { AppProviders } from "../providers";

export function SignInPanel() {
  const router = useRouter();
  const enterApp = useCallback((openDeposit: boolean) => {
    router.replace(openDeposit ? "/app?deposit=1" : "/app");
  }, [router]);

  return <AppProviders onSignedIn={enterApp} />;
}
