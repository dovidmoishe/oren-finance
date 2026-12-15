import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAgentThreadMessages, setAgentTokenProvider, streamAgentMessage } from "@/services/agent-service";
import { setSessionTokenProvider } from "@/services/session-token";

const fetchMock = vi.fn<typeof fetch>();
const authorization = (call: number) => new Headers(fetchMock.mock.calls[call][1]?.headers).get("Authorization");

beforeEach(() => {
  fetchMock.mockImplementation(async (url) =>
    String(url).includes("/message/stream")
      ? new Response("", { headers: { "content-type": "text/event-stream" } })
      : Response.json({ messages: [] }),
  );
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  setSessionTokenProvider(undefined);
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe("agent research auth", () => {
  it("sends the verified bearer token with streaming and history", async () => {
    setAgentTokenProvider(async () => "privy-token");
    await streamAgentMessage({ walletAddress: "owned", message: "Research NVDA" }, () => {});
    await getAgentThreadMessages("thread-id", "owned");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(authorization(0)).toBe("Bearer privy-token");
    expect(authorization(1)).toBe("Bearer privy-token");
  });

  it("waits for a session provider registered after history starts loading", async () => {
    const pending = getAgentThreadMessages("thread-id", "owned");
    setTimeout(() => setAgentTokenProvider(async () => "late-token"), 0);
    await pending;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(authorization(0)).toBe("Bearer late-token");
  });
});
