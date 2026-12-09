"use client";

import { useT } from "@/i18n/i18n";
import { useAgentModelInfo } from "./agent-model-info";
import { ModelMark } from "./model-mark";

/** The model that wrote a reply, as a quiet line under it. Older replies have none. */
export function AgentReplyModel({ model }: { model: string | undefined }) {
  const t = useT();
  const info = useAgentModelInfo(model);
  if (!info) return null;
  return (
    <p
      aria-label={t("agent.modelPicker.writtenBy", { model: info.label })}
      className="mt-2 inline-flex items-center gap-1.5 text-[11px] leading-4 text-muted"
    >
      <ModelMark className="size-3" provider={info.provider} />
      <span aria-hidden="true">{info.label}</span>
    </p>
  );
}
