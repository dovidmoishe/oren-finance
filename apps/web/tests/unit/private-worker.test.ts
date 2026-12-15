import { expect, it, vi } from "vitest";

it("rejects invalid messages and page-selected API targets without blocking the next request", async () => {
  const postMessage = vi.fn();
  const scope = { postMessage, onmessage: vi.fn<(event: { data: unknown }) => void>() };
  vi.stubGlobal("self", scope);
  try {
    await import("../../workers/private-balance.worker");
    scope.onmessage({ data: null });
    scope.onmessage({ data: { id: 1, request: null } });
    const signature = new Uint8Array(64).fill(1);
    scope.onmessage({ data: { id: 2, request: {
      type: "open", wallet: "wallet", signature, baseUrl: "https://example.org",
    } } });
    expect(signature).toEqual(new Uint8Array(64));
    scope.onmessage({ data: { id: 3, request: { type: "close" } } });
    await vi.waitFor(() => expect(postMessage).toHaveBeenCalledWith({ id: 3, ok: true, result: { closed: true } }));
    for (const id of [1, 2]) expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({ id, ok: false }));
  } finally {
    vi.unstubAllGlobals();
  }
});
