// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTO_QUOTE_DELAY_MS, useAutoQuote } from "@/hooks/use-auto-quote";
import type { QuoteResponse } from "@/types";

const NOW = Date.parse("2026-12-07T12:00:00.000Z");
const quote = (expiresAt: string) => ({ expiresAt }) as unknown as QuoteResponse;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

type Props = { quoteKey?: string; activeQuote?: QuoteResponse; onQuote: () => void };
const setup = (initialProps: Props) => renderHook((props: Props) => useAutoQuote({ quoteKey: props.quoteKey, activeQuote: props.activeQuote, onQuote: props.onQuote }), { initialProps });

describe("useAutoQuote", () => {
  it("quotes once the user stops typing", () => {
    const onQuote = vi.fn();
    const { rerender } = setup({ quoteKey: "w:nvda:buy:1", onQuote });
    act(() => vi.advanceTimersByTime(AUTO_QUOTE_DELAY_MS - 1));
    rerender({ quoteKey: "w:nvda:buy:10", onQuote });
    act(() => vi.advanceTimersByTime(AUTO_QUOTE_DELAY_MS - 1));
    expect(onQuote).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onQuote).toHaveBeenCalledTimes(1);
  });

  it("stays paused without a key", () => {
    const onQuote = vi.fn();
    setup({ quoteKey: undefined, onQuote });
    act(() => vi.advanceTimersByTime(AUTO_QUOTE_DELAY_MS * 4));
    expect(onQuote).not.toHaveBeenCalled();
  });

  it("does not re-quote a live quote", () => {
    const onQuote = vi.fn();
    setup({ quoteKey: "k", activeQuote: quote("2026-12-07T12:00:30.000Z"), onQuote });
    act(() => vi.advanceTimersByTime(AUTO_QUOTE_DELAY_MS * 4));
    expect(onQuote).not.toHaveBeenCalled();
  });

  it("re-quotes an expired quote only after forget()", () => {
    const onQuote = vi.fn();
    const live = quote("2026-12-07T12:00:30.000Z");
    const { rerender, result } = setup({ quoteKey: "k", activeQuote: live, onQuote });
    const expired = quote("2026-12-07T11:59:00.000Z");
    rerender({ quoteKey: "k", activeQuote: expired, onQuote });
    act(() => vi.advanceTimersByTime(AUTO_QUOTE_DELAY_MS * 2));
    expect(onQuote).not.toHaveBeenCalled();

    act(() => result.current.forget());
    rerender({ quoteKey: "k", activeQuote: quote("2026-12-07T11:59:01.000Z"), onQuote });
    act(() => vi.advanceTimersByTime(AUTO_QUOTE_DELAY_MS));
    expect(onQuote).toHaveBeenCalledTimes(1);
  });

  it("uses the latest callback without restarting the timer", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = setup({ quoteKey: "k", onQuote: first });
    act(() => vi.advanceTimersByTime(AUTO_QUOTE_DELAY_MS - 10));
    rerender({ quoteKey: "k", onQuote: second });
    act(() => vi.advanceTimersByTime(10));
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
