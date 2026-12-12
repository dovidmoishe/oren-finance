// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "./support/render";

const route = vi.hoisted(() => ({ pathname: "/app/settings" }));
vi.mock("next/navigation", () => ({ usePathname: () => route.pathname, useSearchParams: () => new URLSearchParams() }));
vi.mock("next/link", () => ({ default: ({ children, href, ...props }: { children: ReactNode; href: string }) => <a href={href} {...props}>{children}</a> }));

const { SettingsLinks } = await import("@/components/settings/settings-panel");

const sections = [
  { name: "Account", path: "/app/settings" },
  { name: "Preferences", path: "/app/settings/preferences" },
  { name: "Agent connections", path: "/app/settings/connections" },
];

function renderAt(pathname: string, connection?: string) {
  route.pathname = pathname;
  return renderWithProviders(<SettingsLinks connection={connection} />);
}

describe("settings navigation", () => {
  it("marks one section current and keeps a pending connection across every section", () => {
    for (const current of sections) {
      const { unmount } = renderAt(current.path, "pending_42");
      const links = screen.getAllByRole("link");
      expect(links.filter((link) => link.getAttribute("aria-current") === "page")).toEqual([screen.getByRole("link", { name: current.name })]);
      for (const section of sections) {
        expect(screen.getByRole("link", { name: section.name })).toHaveAttribute("href", `${section.path}?connection=pending_42`);
      }
      unmount();
    }
  });

  it("never copies an untrusted return target into its links", () => {
    for (const value of [undefined, "https://evil.example", "../other", "a?connection=b", "x".repeat(201)]) {
      const { unmount } = renderAt("/app/settings", value);
      for (const link of screen.getAllByRole("link")) expect(link.getAttribute("href")).not.toContain("?connection=");
      expect(screen.getByRole("link", { name: "Agent connections" })).toHaveAttribute("href", "/app/settings/connections");
      unmount();
    }
  });
});
