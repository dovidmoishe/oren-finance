import { useEffect } from "react";
import { setAgentTokenProvider } from "@/services/agent-service";

/** Lets owner-only API calls read the Privy session token while signed in. */
export function useSessionTokenBridge(authenticated: boolean, getAccessToken: () => Promise<string | null>) {
  useEffect(() => {
    setAgentTokenProvider(authenticated ? getAccessToken : undefined);
    return () => setAgentTokenProvider(undefined);
  }, [authenticated, getAccessToken]);
}
