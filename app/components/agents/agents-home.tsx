"use client";

import { useOrenAuth } from "@/components/auth/auth-context";
import { Disclosure, Gate } from "@/components/strategies/parts";
import { useStrategiesQuery, useStrategyRunsQuery } from "@/hooks/queries/strategies";
import { useAskOren } from "@/hooks/use-ask-oren";
import { useI18n } from "@/i18n/i18n";
import { splitAgents, type RunSummary } from "@/lib/agents";
import { formatUsd } from "@/lib/strategies";
import { AgentCard } from "./agent-card";
import { DescribeAgent } from "./describe-agent";
import { PlaybookList } from "./playbook-list";

/** Paper money each new agent starts with. */
export const AGENT_STARTING_USD = 10_000;

/**
 * The agents home: describe a new agent to Oren, the user's agents (ended ones
 * folded away), and the playbooks an agent can start from.
 */
export function AgentsHome() {
  const { locale, t } = useI18n();
  const auth = useOrenAuth();
  const userId = auth.authenticated ? auth.userId : undefined;
  const strategies = useStrategiesQuery(userId, auth.getAccessToken);
  const runs = useStrategyRunsQuery(userId, auth.getAccessToken);
  const ask = useAskOren();
  const data = strategies.data && runs.data ? { playbooks: strategies.data.strategies, runs: runs.data } : undefined;
  const error = strategies.error ?? runs.error;
  const reload = () => {
    void strategies.refetch();
    void runs.refetch();
  };
  const { active, ended } = splitAgents(data?.runs ?? []);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6 sm:px-6">
      <header>
        <h1 className="font-display text-3xl font-medium">{t("strategies.title")}</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">{t("strategies.intro")}</p>
      </header>

      {!data ? (
        <Gate auth={auth} loading={strategies.isPending || runs.isPending} error={error?.message} hasData={false} onRetry={reload} />
      ) : (
        <>
          <DescribeAgent canAsk={ask.canAsk} onDescribe={ask.describe} />

          {data.runs.length === 0 ? (
            <p className="text-sm text-muted">{t("agents.home.firstAgent", { amount: formatUsd(AGENT_STARTING_USD, locale) })}</p>
          ) : (
            <section aria-labelledby="your-agents" className="space-y-2">
              <h2 className="text-lg" id="your-agents">{t("agents.home.yours")}</h2>
              <AgentList runs={active} canAsk={ask.canAsk} onAsk={ask.askAgent} />
              {ended.length > 0 && (
                <Disclosure title={t("agents.home.ended")} summary={t("agents.home.endedSummary", { count: ended.length })}>
                  <AgentList runs={ended} canAsk={false} onAsk={ask.askAgent} />
                </Disclosure>
              )}
            </section>
          )}

          <PlaybookList playbooks={data.playbooks} />
        </>
      )}
    </div>
  );
}

function AgentList({ runs, canAsk, onAsk }: { runs: RunSummary[]; canAsk: boolean; onAsk: (agent: { id: string; name: string }) => void }) {
  if (!runs.length) return null;
  return (
    <ul className="space-y-2">
      {runs.map((run) => (
        <AgentCard key={run.id} run={run} canAsk={canAsk} onAsk={() => onAsk({ id: run.id, name: run.name })} />
      ))}
    </ul>
  );
}
