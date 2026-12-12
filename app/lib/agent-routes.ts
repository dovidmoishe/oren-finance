/**
 * Where the agents pages live. A paper run is an agent, a strategy version is
 * a playbook, and a strategy test is a try on history. Old `/app/strategies`
 * links redirect here (see `next.config.ts`).
 */
export const AGENTS_HOME = "/app/agents";

export const agentHref = (runId: string) => `${AGENTS_HOME}/${encodeURIComponent(runId)}`;

/** A playbook's page; `query` carries settings from a try on history. */
export const playbookHref = (versionId: string, query?: string) =>
  `${AGENTS_HOME}/playbooks/${encodeURIComponent(versionId)}${query ? `?${query}` : ""}`;

export const agentTestHref = (testId: string) => `${AGENTS_HOME}/tests/${encodeURIComponent(testId)}`;
