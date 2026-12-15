import { describe, expect, it } from "vitest";
import { mcpConnector, mcpConnectorForKind } from "@/services/mcp-connector";

describe("MCP connector branding", () => {
  it.each([
    ["https://claude.ai/api/mcp/auth_callback", "Claude"],
    ["https://www.cursor.com/agents/mcp/oauth/callback", "Cursor"],
    ["http://localhost:8787/callback", "Cursor"],
    ["cursor://anysphere.cursor-mcp/oauth/callback", "Cursor"],
    ["http://127.0.0.1:45678/callback", "Codex"],
    ["http://127.0.0.1:45678/callback/abcdefgh_123", "Codex"],
  ])("brands %s as %s, matching the API allowlist", (callback, name) => {
    expect(mcpConnector(callback)?.name).toBe(name);
    expect(mcpConnector(callback)?.logo).toBe(`/integrations/${name.toLowerCase()}.svg`);
  });

  it("brands the Oren Terminal loopback callback", () => {
    expect(mcpConnector("http://127.0.0.1:45678/oren-terminal/callback/abcdefgh_123")?.name).toBe("Oren Terminal");
    expect(mcpConnectorForKind("terminal")?.name).toBe("Oren Terminal");
    expect(mcpConnector("http://127.0.0.1:45678/oren-terminal/callback/short")).toBeUndefined();
    expect(mcpConnector("http://localhost:45678/oren-terminal/callback/abcdefgh_123")).toBeUndefined();
  });

  it.each([
    undefined, "", "invalid",
    "https://claude.ai.evil.test/api/mcp/auth_callback",
    "https://claude.ai/api/mcp/auth_callback?next=evil",
    "https://grok.com.example/connectors-oauth-exchange-code/",
    "https://grok.com/connectors-oauth-exchange-code/?next=elsewhere",
    "https://www.cursor.com.evil.test/agents/mcp/oauth/callback",
    "cursor://evil.cursor-mcp/oauth/callback",
    "http://localhost:9999/callback",
    "http://127.0.0.1:45678/callback?next=evil",
    "http://127.0.0.1:45678/callback#evil",
    "http://user@127.0.0.1:45678/callback",
    "http://127.0.0.1:45678/callback/short",
    "http://127.0.0.1.evil.test:45678/callback",
    "https://127.0.0.1:45678/callback",
  ])("keeps the generic presentation for unrecognized or lookalike callback %s", (callback) => {
    expect(mcpConnector(callback)).toBeUndefined();
  });

  it("reuses the consent names and logos for stored connection families, with a safe fallback", () => {
    for (const [kind, callback] of [
      ["claude", "https://claude.ai/api/mcp/auth_callback"],
      ["cursor", "https://www.cursor.com/agents/mcp/oauth/callback"],
      ["grok", "https://grok.com/connectors-oauth-exchange-code/"],
      ["codex", "http://127.0.0.1:45678/callback"],
    ]) expect(mcpConnectorForKind(kind)).toEqual(mcpConnector(callback));
    for (const kind of [undefined, null, "", "unknown", "__proto__", "constructor"]) expect(mcpConnectorForKind(kind)).toBeUndefined();
  });
});
