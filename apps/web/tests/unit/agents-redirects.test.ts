// @vitest-environment node
import { expect, it } from "vitest";
import { loadNextConfig } from "./support/next-config";

it("sends old strategy links to the agents pages", async () => {
  const config = await loadNextConfig({ NODE_ENV: "production" });
  const redirects = (await config.redirects?.()) ?? [];
  const to = (source: string) => redirects.find((r) => r.source === source)?.destination;
  expect(to("/app/strategies")).toBe("/app/agents");
  expect(to("/app/strategies/runs/:runId")).toBe("/app/agents/:runId");
  expect(to("/app/strategies/tests/:testId")).toBe("/app/agents/tests/:testId");
  expect(to("/app/strategies/:versionId")).toBe("/app/agents/playbooks/:versionId");
  // The two-segment routes come first, so a run or test never lands on the playbook redirect.
  const order = ["/app/strategies/runs/:runId", "/app/strategies/tests/:testId", "/app/strategies/:versionId"].map((s) => redirects.findIndex((r) => r.source === s));
  expect(order).toEqual([...order].sort((a, b) => a - b));
});
