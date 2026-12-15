// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { expect, it, vi } from "vitest";
import { FairScaleReviews } from "@/components/landing/fairscale-reviews";
import messages from "@/i18n/messages/en.json";
import { contentSecurityPolicy } from "@/lib/content-security-policy";

vi.mock("next-intl/server", () => ({
  getTranslations: async () => createTranslator({ locale: "en", messages, namespace: "landing" }),
}));

it("allows the displayed Oren review frame without allowing every FairScale page", async () => {
  render(await FairScaleReviews());
  const frame = screen.getByTitle(/FairScale/);
  if (!(frame instanceof HTMLIFrameElement)) throw new Error("Missing review frame");
  const url = new URL(frame.src);
  expect(url.hostname).toBe("fairscale.xyz");
  for (const policy of [contentSecurityPolicy(), contentSecurityPolicy("nonce")]) {
    const sources = policy.match(/frame-src ([^;]+)/)?.[1].split(" ");
    expect(sources).toContain(frame.src);
    expect(sources).not.toContain(url.origin);
  }
});
