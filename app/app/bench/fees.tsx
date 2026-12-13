"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";

const FeeContext = createContext<{
  cost: number;
  setCost: (index: number) => void;
} | null>(null);

export function FeeProvider({ children }: { children: ReactNode }) {
  const [cost, setCost] = useState(0);
  return <FeeContext.Provider value={{ cost, setCost }}>{children}</FeeContext.Provider>;
}

export function useFees() {
  const value = useContext(FeeContext);
  if (!value) throw new Error("Missing Bench fee selection");
  return value;
}

export function FeeToggle() {
  const { cost, setCost } = useFees();
  const t = useTranslations("bench");
  return (
    <div className="flex w-fit rounded-full bg-zinc-100 p-1" role="group" aria-label={t("simFee")}>
      {(["noFees", "tenBps"] as const).map((label, i) => (
        <button
          key={label}
          type="button"
          aria-pressed={cost === i}
          onClick={() => setCost(i)}
          className="cursor-pointer rounded-full px-3 py-1 text-xs! font-medium aria-pressed:bg-zinc-950 aria-pressed:text-white sm:text-sm!"
        >
          {t(label)}
        </button>
      ))}
    </div>
  );
}
