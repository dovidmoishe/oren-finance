// @vitest-environment node
import { describe, expect, it } from "vitest";
import { validateMcpSignerConfig } from "../../scripts/validate-mcp-signer-config.mjs";

describe("MCP signer build config", () => {
  it("requires both reviewed public signer pins in production web images", () => {
    const env = { NEXT_PUBLIC_DEPLOYMENT_ENV: "production", NEXT_PUBLIC_MCP_SIGNER_QUORUM_ID: "quorum", NEXT_PUBLIC_MCP_SIGNER_POLICY_ID: "policy" };
    expect(() => validateMcpSignerConfig(env)).not.toThrow();
    for (const key of ["NEXT_PUBLIC_MCP_SIGNER_QUORUM_ID", "NEXT_PUBLIC_MCP_SIGNER_POLICY_ID"]) {
      expect(() => validateMcpSignerConfig({ ...env, [key]: "" })).toThrow(/Production chat trading requires/);
    }
  });

  it("does not enroll production signers in isolated previews", () => {
    expect(() => validateMcpSignerConfig({ NEXT_PUBLIC_DEPLOYMENT_ENV: "preview" })).not.toThrow();
  });
});
