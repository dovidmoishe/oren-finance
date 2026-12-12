import { describe, expect, it } from "vitest";
import { parseAgentSseChunk } from "@/services/agent-sse";

const event = {
  type: "assistant_delta",
  turnId: "turn-1",
  sequence: 4,
  timestamp: "2026-09-14T12:00:00.000Z",
  delta: "MU looks constructive.",
};

describe("parseAgentSseChunk", () => {
  it("parses an event split at every possible chunk boundary", () => {
    const frame = `data: ${JSON.stringify(event)}\r\n\r\n`;
    for (let split = 0; split <= frame.length; split += 1) {
      let result = parseAgentSseChunk("", frame.slice(0, split));
      const events = [...result.events];
      result = parseAgentSseChunk(result.buffer, frame.slice(split), true);
      events.push(...result.events);
      expect(events, `split ${split}`).toEqual([event]);
      expect(result.buffer, `buffer at split ${split}`).toBe("");
    }
  });

  it("ignores keepalives and parses multiple ordered events", () => {
    const completed = { ...event, type: "turn_completed", sequence: 5, threadId: "thread", message: { id: "1", role: "assistant", content: "ok", createdAt: event.timestamp } };
    const payload = `: keepalive\n\ndata: ${JSON.stringify(event)}\n\ndata: ${JSON.stringify(completed)}\n\n`;
    expect(parseAgentSseChunk("", payload, true).events).toEqual([event, completed]);
  });

  it("flushes a final frame without a trailing blank line", () => {
    const result = parseAgentSseChunk("", `data: ${JSON.stringify(event)}`, true);
    expect(result.events).toEqual([event]);
    expect(result.buffer).toBe("");
  });
});

it("keeps events on both sides of a broken frame", () => {
  const frame = `data: ${JSON.stringify(event)}\n\n`;
  expect(parseAgentSseChunk("", frame + "data: {\n\ndata: null\n\ndata: {\"type\":\"turn_completed\"}\n\n" + frame).events).toEqual([event, event]);
});
