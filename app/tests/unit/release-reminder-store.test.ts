// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Service = Partial<Record<"listReleaseReminders" | "createReleaseReminder" | "deleteReleaseReminder", (...args: never[]) => unknown>>;

/** A fresh store wired to the given fake reminder service. */
async function fixture(service: Service) {
  vi.resetModules();
  vi.doMock("@/services/reminder-service", () => service);
  const { useReleaseReminderStore: store } = await import("@/store/release-reminder-store");
  // The same module instance the store checks with `instanceof`.
  const { ApiError } = await import("@/services/api-client");
  return { store, state: () => store.getState(), ApiError };
}

const token = async () => "session-token";
const listed = (reminders: unknown[] = [], extra = {}) => ({ enabled: true, emailVerified: true, reminders, ...extra });

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.doUnmock("@/services/reminder-service");
});

describe("release reminder store", () => {
  it("shares one list request per account across every bell on the page", async () => {
    const calls: Array<string | null> = [];
    const { store, state } = await fixture({
      listReleaseReminders: async (getAccessToken: () => Promise<string | null>) => {
        calls.push(await getAccessToken());
        return listed([{ id: "r1", eventId: "cpi", remindAt: "2026-12-10T13:15:00.000Z" }]);
      },
    });
    await Promise.all([1, 2, 3].map(() => store.getState().load("owner", token)));
    await store.getState().load("owner", token);
    expect(calls).toEqual(["session-token"]);
    expect(state().loaded).toBe(true);
    expect(state().reminders.cpi?.id).toBe("r1");

    await store.getState().load("someone-else", token);
    expect(calls).toHaveLength(2);
    expect(state().owner).toBe("someone-else");
  });

  it("turns a reminder on and off, and flips back with a notice when the request fails", async () => {
    const created: string[] = [];
    const deleted: string[] = [];
    let failNext: Error | undefined;
    const { store, state, ApiError } = await fixture({
      listReleaseReminders: async () => listed(),
      createReleaseReminder: async (_token: unknown, eventId: string) => {
        created.push(eventId);
        if (failNext) throw failNext;
        return { id: `reminder-${eventId}`, eventId, remindAt: "2026-12-10T13:15:00.000Z" };
      },
      deleteReleaseReminder: async (_token: unknown, id: string) => {
        deleted.push(id);
        return { canceled: true };
      },
    });
    await store.getState().load("owner", token);

    const pending = store.getState().toggle("owner", "cpi", token);
    expect(state().busy.cpi).toBe(true);
    expect(state().reminders.cpi).toBeTruthy();
    // A second tap while the first is in flight is ignored.
    await store.getState().toggle("owner", "cpi", token);
    await pending;
    expect(created).toEqual(["cpi"]);
    expect(state().reminders.cpi?.id).toBe("reminder-cpi");
    expect(state().busy.cpi).toBeUndefined();

    await store.getState().toggle("owner", "cpi", token);
    expect(deleted).toEqual(["reminder-cpi"]);
    expect(state().reminders.cpi).toBeUndefined();

    failNext = new ApiError("You can have up to 50 release reminders", 409);
    await store.getState().toggle("owner", "gdp", token);
    expect(state().reminders.gdp).toBeUndefined();
    expect(state().notices.gdp).toBe("limit");
    failNext = new Error("offline");
    await store.getState().toggle("owner", "ppi", token);
    expect(state().notices.ppi).toBe("failed");

    vi.runAllTimers();
    expect(state().notices).toEqual({});
  });

  it("explains an unverified email without calling the API", async () => {
    const create = vi.fn();
    const { store, state } = await fixture({
      listReleaseReminders: async () => listed([], { emailVerified: false }),
      createReleaseReminder: create,
    });
    await store.getState().load("owner", token);
    await store.getState().toggle("owner", "cpi", token);
    expect(create).not.toHaveBeenCalled();
    expect(state().notices.cpi).toBe("verifyEmail");
    expect(state().reminders.cpi).toBeUndefined();
  });

  it("stays quiet after a failed list instead of retrying for every row", async () => {
    const list = vi.fn(async () => { throw new Error("offline"); });
    const { store, state } = await fixture({ listReleaseReminders: list });
    await store.getState().load("owner", token);
    await store.getState().load("owner", token);
    expect(list).toHaveBeenCalledTimes(1);
    expect(state().loaded).toBe(false);
  });
});
