"use client";

import Link from "next/link";
import { ChevronRightIcon } from "lucide-react";
import { useI18n } from "@/i18n/i18n";
import { playbookHref } from "@/lib/agent-routes";
import { VERSION_STATUS_LABEL, type StrategySummary } from "@/lib/strategies";
import { Pill } from "@/components/strategies/parts";

/** Playbooks an agent can follow: Oren's built-ins, then the user's own. Each row opens the playbook. */
export function PlaybookList({ playbooks }: { playbooks: StrategySummary[] }) {
  const { t } = useI18n();
  const builtIn = playbooks.filter((p) => p.authorKind === "oren");
  const mine = playbooks.filter((p) => p.authorKind !== "oren");
  return (
    <section aria-labelledby="playbooks-title" className="space-y-2">
      <h2 className="text-lg" id="playbooks-title">{t("agents.playbooks.title")}</h2>
      <Rows items={builtIn} />
      {mine.length > 0 && (
        <>
          <h3 className="pt-3 text-sm font-semibold">{t("agents.playbooks.mine")}</h3>
          <Rows items={mine} />
        </>
      )}
    </section>
  );
}

function Rows({ items }: { items: StrategySummary[] }) {
  const { t } = useI18n();
  if (!items.length) return null;
  return (
    <ul className="divide-y divide-border rounded-2xl border border-border bg-panel px-4">
      {items.map((p) => (
        <li key={p.id}>
          <Link
            href={playbookHref(p.versionId)}
            className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-3 transition-colors hover:text-foreground/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20"
          >
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">{p.name}</span>
                {p.status === "draft" && <Pill tone="warning">{t(VERSION_STATUS_LABEL[p.status])}</Pill>}
              </span>
              <span className="mt-0.5 block truncate text-xs text-muted">{p.summary}</span>
            </span>
            <span className="hidden shrink-0 text-xs text-muted tabular-nums sm:block">
              {p.defaultAssets.slice(0, 4).join(" · ")}{p.defaultAssets.length > 4 ? " …" : ""}
            </span>
            <ChevronRightIcon className="size-4 shrink-0 text-muted" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
