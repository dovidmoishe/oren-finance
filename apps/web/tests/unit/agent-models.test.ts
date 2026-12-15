import { describe, expect, it } from "vitest";
import { parseAgentModels } from "@/lib/agent-models";

const good = {
  models: [{ id: "fast", label: "Fast", provider: "openai", providerName: "OpenAI", weight: 1, canAuthor: false }],
  selected: "fast",
  defaultModel: "fast",
  allowance: { limit: 200, used: 3, remaining: 197, resetsAt: null },
};

describe("chat model responses", () => {
  it("keeps a well-formed catalog", () => {
    expect(parseAgentModels(good)).toEqual(good);
    expect(parseAgentModels({ ...good, allowance: null }).allowance).toBeNull();
  });

  it("keeps a model from a provider this build has no mark for", () => {
    const newer = { ...good, models: [{ ...good.models[0], provider: "acme", providerName: "Acme" }] };
    expect(parseAgentModels(newer).models[0]).toMatchObject({ provider: "acme", providerName: "Acme" });
  });

  it("refuses a response the picker cannot trust", () => {
    expect(() => parseAgentModels({ ...good, models: "fast" })).toThrow();
    expect(() => parseAgentModels({ ...good, models: [{ ...good.models[0], provider: "" }] })).toThrow();
    expect(() => parseAgentModels({ ...good, models: [{ ...good.models[0], providerName: undefined }] })).toThrow();
    expect(() => parseAgentModels({ ...good, selected: 3 })).toThrow();
    expect(() => parseAgentModels({ ...good, allowance: { limit: "200" } })).toThrow();
    expect(() => parseAgentModels(null)).toThrow();
  });
});
