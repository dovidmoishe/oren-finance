import { useBenchData } from "./bench-data";
import { useState } from "react";
import { Download } from "lucide-react";
import { stats, names, suites, usd } from "./study";
import { useTranslations } from "next-intl";
import { control } from "./control";

function ComparisonStats({ id }: { id: string }) {
  const { study } = useBenchData();
  const t = useTranslations("bench");
  const r = stats(study, id);
  return (
    <div className="flex flex-wrap gap-x-5 gap-y-2 rounded-2xl border border-border bg-white p-4 text-sm tabular-nums">
      {[
        [t("score"), `${r.passed}/${r.total}`],
        [t("time"), `${r.median.toFixed(1)}s`],
        [t("cost"), usd(r.cost)],
      ].map(([label, value]) => (
        <span key={label}>
          <span className="mb-0.5 block text-xs text-muted">{label}</span>
          <strong className="font-semibold text-zinc-950">{value}</strong>
        </span>
      ))}
    </div>
  );
}

export function Compare() {
  const { study } = useBenchData();
  const t = useTranslations("bench");
  const [pair, setPair] = useState(["gemini-4-neon", "gemini-4-hydrogen"]);
  const rows = pair.map((id) => stats(study, id));
  return (
    <>
      <p className="mb-5 text-sm text-muted">{t("compareHint")}</p>
      <div className="grid grid-cols-2 gap-3">
        {pair.map((id, i) => (
          <select
            key={i}
            className={control}
            aria-label={t(i ? "right" : "left")}
            value={id}
            onChange={(e) =>
              setPair(pair.map((v, j) => (i === j ? e.target.value : v)))
            }
          >
            {study.models.map((m) => (
              <option
                disabled={pair[1 - i] === m.gatewayModel}
                key={m.gatewayModel}
                value={m.gatewayModel}
              >
                {names[m.gatewayModel] ?? m.gatewayModel}
              </option>
            ))}
          </select>
        ))}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3">
        {pair.map((id) => (
          <ComparisonStats id={id} key={id} />
        ))}
      </div>
      <div className="mt-6 overflow-hidden rounded-2xl border border-border bg-white">
        {suites.map((s, i) => (
          <div key={s} className="border-b border-border px-4 py-4 last:border-b-0 sm:px-5">
            <h3 className="text-center text-sm font-medium text-zinc-950">{s}</h3>
            <p className="mt-0.5 text-center text-xs text-muted">{t(s)}</p>
            <div className="mt-3 grid grid-cols-2 gap-4">
              {rows.map((row, j) => (
                <div
                  className={
                    "flex items-center gap-3 " + (j ? "" : "flex-row-reverse")
                  }
                  key={row.id}
                >
                  <div className="grid flex-1 grid-cols-5 gap-1">
                    {row.groups[i].rows.map((r) => (
                      <div
                        key={r.attempt}
                        className={
                          "h-2.5 rounded-sm " +
                          (r.pass
                            ? j
                              ? "bg-[#208376]"
                              : "bg-[#7961d5]"
                            : "bg-zinc-200")
                        }
                      />
                    ))}
                  </div>
                  <span className="text-sm font-medium tabular-nums">
                    {row.groups[i].rows.filter((r) => r.pass).length}/5
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

export function Method() {
  const { study } = useBenchData();
  const t = useTranslations("bench");
  const steps = [
    ["step1Title", "step1Body"],
    ["step2Title", "step2Body"],
    ["step3Title", "step3Body"],
    ["step4Title", "step4Body"],
    ["step5Title", "step5Body"],
    ["step6Title", "step6Body"],
  ] as const;

  const downloads = [
    { href: "/bench/blind.json", label: t("blindDownload") },
    { href: "/bench/year.json", label: t("historyDownload") },
    { href: "/bench/study.json", label: t("data") },
    { href: "/bench/season.json", label: t("entries") },
  ];

  return (
    <div className="max-w-4xl">
      <h2 className="text-2xl font-medium tracking-tight sm:text-3xl">
        {t("methodTitle")}
      </h2>

      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {steps.map(([titleKey, bodyKey]) => (
          <div
            key={titleKey}
            className="rounded-2xl border border-border bg-white p-4"
          >
            <h3 className="text-sm font-semibold text-zinc-950">
              {t(titleKey)}
            </h3>
            <p className="mt-1.5 text-sm leading-6 text-muted">{t(bodyKey)}</p>
          </div>
        ))}
      </div>

      <div className="mt-8 grid gap-3 sm:grid-cols-2">
        {downloads.map((d) => (
          <a
            key={d.href}
            download
            href={d.href}
            className="flex items-center gap-3 rounded-xl border border-border bg-zinc-50/70 px-4 py-3 text-sm font-medium text-zinc-900 transition hover:bg-zinc-100"
          >
            <Download size={15} className="shrink-0 text-zinc-600" />
            <span>{d.label}</span>
          </a>
        ))}
      </div>

      <div className="mt-9 max-w-3xl space-y-6">
        {(
          [
            ["historyMethod", "marketData"],
            ["historicalLimits", "caveats"],
            ["forwardStudy", "forwardDetail"],
            ["design", "description"],
            ["metrics", "reading"],
            ["coverage", "batches"],
            ["costs", "costInfo"],
            ["simulation", "fills"],
            ["limitations", "limits"],
            ["historical", "prior"],
          ] as const
        ).map(([h, p]) => (
          <section key={h} className="border-t border-border pt-5 first:border-t-0 first:pt-0">
            <h3 className="text-sm font-semibold text-zinc-950">{t(h)}</h3>
            <p className="mt-1.5 text-sm leading-6 text-muted">
              {t(p, {
                tokens: study.protocol.maxOutputTokens,
                seconds: study.protocol.timeoutMs / 1000,
              })}
            </p>
          </section>
        ))}

        <section className="border-t border-border pt-5">
          <h3 className="text-sm font-semibold text-zinc-950">{t("related")}</h3>
          <p className="mt-1.5 text-sm leading-6 text-muted">
            {t("relatedInfo")}
          </p>
          <a
            className="mt-2 inline-block text-sm font-medium underline"
            href="https://github.com/lgalabru/machine-trading/blob/main/specs/reference/grading.md"
          >
            {t("gradingLink")}
          </a>
        </section>

        <p className="break-all font-mono text-xs text-muted">
          {t("release")} · {study.fingerprint}
        </p>
      </div>
    </div>
  );
}
