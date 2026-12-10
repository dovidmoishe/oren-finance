import { describe, expect, it } from "vitest";
import { wrappedKindParam, wrappedShareUrl } from "@/lib/wrapped";

describe("wrapped share kind", () => {
  it("keeps a lookup's chosen kind on the public link", () => {
    const url = new URL(wrappedShareUrl("abcdefghijkl", "crypto"));
    expect(url.pathname).toBe("/wrapped/abcdefghijkl");
    expect(url.searchParams.get("kind")).toBe("crypto");
    expect(url.searchParams.get("utm_campaign")).toBe("wrapped_2026");
  });

  it("leaves an owner link on the saved kind", () => {
    expect(new URL(wrappedShareUrl("abcdefghijkl")).searchParams.get("kind")).toBeNull();
  });

  it("accepts only stocks or crypto from a query", () => {
    expect(wrappedKindParam("crypto")).toBe("crypto");
    expect(wrappedKindParam(["stocks"])).toBe("stocks");
    expect(wrappedKindParam("bonds")).toBeUndefined();
    expect(wrappedKindParam(undefined)).toBeUndefined();
  });
});
