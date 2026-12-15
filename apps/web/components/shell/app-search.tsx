"use client";

import { X as XIcon, Search as SearchIcon } from "lucide-react";

import Link from "next/link";
import { useEffect, useState, type RefObject } from "react";
import { StockLogo } from "@/components/stock/stock-logo";
import { useT } from "@/i18n/i18n";
import { useStockSearch } from "@/hooks/queries/market";
import { useDebouncedValue } from "@/hooks/use-debounced-value";

export function AppSearch({ dialog }: { dialog: RefObject<HTMLDialogElement | null> }) {
  const t = useT();
  const [query, setQuery] = useState("");
  const term = query.trim();
  const debouncedTerm = useDebouncedValue(term, 250);
  const search = useStockSearch(debouncedTerm);
  // Results belong to the term on screen only once its search has answered.
  const current = term && debouncedTerm === term && !search.isPending
    ? { stocks: search.data?.slice(0, 8) ?? [], failed: search.isError }
    : undefined;

  useEffect(() => {
    function onShortcut(event: KeyboardEvent) {
      if (event.key !== "/" || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey
        || document.querySelector("dialog[open], :popover-open")
        || (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest("input, textarea, select, button, a")))) return;
      event.preventDefault();
      dialog.current?.showModal();
    }
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, [dialog]);

  return (
    <dialog
      aria-label={t("markets.searchLabel")}
      className="mx-auto mt-[min(12dvh,6rem)] max-h-[76dvh] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto rounded-2xl border border-border bg-panel p-0 text-foreground shadow-xl backdrop:bg-black/25"
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) event.currentTarget.close();
      }}
      onClose={() => setQuery("")}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.close();
      }}
      ref={dialog}
    >
      <div className="flex items-center gap-2.5 p-3 sm:px-4">
        <SearchIcon aria-hidden="true" className="shrink-0 text-muted" size={19} strokeWidth={1.5} />
        <input
          aria-label={t("markets.searchLabel")}
          className="h-10 min-w-0 flex-1 rounded-md px-1 text-base outline-hidden placeholder:text-muted"
          maxLength={100}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("markets.searchPlaceholder")}
          type="search"
          value={query}
        />
        <button aria-label={t("common.close")} className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-panel-subtle focus-visible:outline-2 focus-visible:outline-focus" onClick={() => dialog.current?.close()} type="button">
          <XIcon aria-hidden="true" size={17} strokeWidth={1.5} />
        </button>
      </div>
      {term && (
        <div className="border-t border-border p-2">
          {current?.stocks.length ? (
            <ul>
              {current.stocks.map((stock) => (
                <li key={stock.assetId}>
                  <Link className="flex min-h-11 items-center gap-3 rounded-lg px-3 py-1.5 hover:bg-panel-subtle focus-visible:outline-2 focus-visible:outline-focus" href={"/app/stocks/" + encodeURIComponent(stock.assetId)} onClick={() => dialog.current?.close()}>
                    <span aria-hidden="true" className="shrink-0"><StockLogo logoUrl={stock.logoUrl} ticker={stock.ticker} /></span>
                    <span className="min-w-14 shrink-0 text-sm font-semibold">{stock.ticker}</span>
                    <span className="min-w-0 truncate text-sm text-muted" title={stock.name}>{stock.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-3 py-2 text-sm text-muted" role="status">
              {!current ? t("markets.searching") : current.failed ? t("markets.unavailable") : t("markets.noResults", { query: term })}
            </p>
          )}
        </div>
      )}
    </dialog>
  );
}
