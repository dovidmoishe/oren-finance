// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useElementVisible } from "@/hooks/use-element-visible";

let report: ((entries: Array<{ isIntersecting: boolean; intersectionRect: { width: number; height: number } }>) => void) | undefined;
const disconnect = vi.fn();
let hidden = false;

function Probe() {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useElementVisible(ref);
  return <div ref={ref}>{visible ? "visible" : "hidden"}</div>;
}

beforeEach(() => {
  hidden = false;
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: typeof report) { report = callback; }
    observe() {}
    disconnect = disconnect;
  });
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
});
afterEach(() => vi.unstubAllGlobals());

describe("useElementVisible", () => {
  it("needs a non-zero intersection and a foreground tab", () => {
    const { unmount } = render(<Probe />);
    expect(screen.getByText("hidden")).toBeInTheDocument();

    act(() => report!([{ isIntersecting: true, intersectionRect: { width: 0, height: 20 } }]));
    expect(screen.getByText("hidden")).toBeInTheDocument();

    act(() => report!([{ isIntersecting: true, intersectionRect: { width: 20, height: 20 } }]));
    expect(screen.getByText("visible")).toBeInTheDocument();

    hidden = true;
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(screen.getByText("hidden")).toBeInTheDocument();

    const remove = vi.spyOn(document, "removeEventListener");
    unmount();
    expect(disconnect).toHaveBeenCalled();
    expect(remove).toHaveBeenCalledWith("visibilitychange", expect.any(Function));
  });
});
