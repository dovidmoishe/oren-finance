import { describe, expect, it } from "vitest";
import { feedbackError, ticketReference } from "@/components/feedback/feedback-rules";

describe("feedback rules", () => {
  it("asks for a subject and message before sending", () => {
    expect(feedbackError("  ", "Hello")).toBe("Add a short subject.");
    expect(feedbackError("Hi", "   ")).toBe("Tell us a bit more in the message.");
    expect(feedbackError("x".repeat(121), "Hello")).toMatch(/under 120/);
    expect(feedbackError("Hi", "x".repeat(4001))).toMatch(/under 4000/);
    expect(feedbackError("Chart is blank", "NVDA chart shows nothing")).toBeUndefined();
  });

  it("turns a ticket id into a short readable code", () => {
    expect(ticketReference("3f0c8a3e-5b8e-4c1a-9a2e-1d2c3b4a5f60")).toBe("#3F0C8A3E");
  });
});
