// @vitest-environment happy-dom
import { act } from "preact/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api, connectLive } from "./api.js";
import type { Outbox } from "./outbox.js";
import { renderHook } from "./test-support.js";
import type { Card, ShiftWithCards } from "./types.js";
import { snapshotKey, useShiftSync } from "./useShiftSync.js";
import { useShiftState } from "./useShiftState.js";

vi.mock("./api.js", async (original) => ({
  ...(await original<typeof import("./api.js")>()),
  api: vi.fn<typeof import("./api.js").api>(),
  connectLive: vi.fn<typeof import("./api.js").connectLive>(),
}));
const request = vi.mocked(api);
const live = vi.mocked(connectLive);

function shiftOn(date: string): ShiftWithCards {
  return {
    id: 1,
    date,
    status: "open",
    cards: [],
    returnedBatches: [],
  } as unknown as ShiftWithCards;
}

function card(number: number): Card {
  return { id: number, shiftId: 1, number, revision: 1, status: "called" } as Card;
}

// Lets the answers already given reach the screen.
const settle = () => act(() => new Promise((resolve) => setImmediate(resolve)));

// A station keeps quiet about a lost connection for the first five seconds.
const wait = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

const unmounts: (() => Promise<void>)[] = [];
let calls: string[];

async function station() {
  const outbox = {
    flush: vi.fn<() => Promise<void>>(() => {
      calls.push("flush");
      return Promise.resolve();
    }),
  } as unknown as Outbox;
  const onSignedOut = vi.fn<() => void>();
  const setNotice = vi.fn<(notice: string) => void>();
  const hook = await renderHook(() => {
    const shiftState = useShiftState();
    const sync = useShiftSync({ username: "pat", outbox, shiftState, onSignedOut, setNotice });
    return { ...sync, shift: shiftState.shift };
  });
  unmounts.push(hook.unmount);
  await settle();
  const handlers = live.mock.calls.at(-1)?.[0];
  if (!handlers) throw new Error("The station did not connect live");
  return { hook, handlers, onSignedOut, setNotice };
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"],
  });
  vi.setSystemTime(new Date(2026, 11, 20, 9, 0));
  localStorage.clear();
  calls = [];
  request.mockReset();
  request.mockImplementation((method, url) => {
    calls.push(`${method} ${url}`);
    return Promise.resolve(shiftOn("2026-12-20"));
  });
  live.mockReset();
  live.mockReturnValue(() => {});
});

afterEach(async () => {
  for (const unmount of unmounts.splice(0)) await unmount();
  vi.useRealTimers();
});

describe("useShiftSync", () => {
  it("sends what is waiting, then loads the day's shift and keeps a copy on the device", async () => {
    const { hook } = await station();

    expect(calls).toEqual(["flush", "GET /api/shifts?date=2026-12-20"]);
    expect(hook.current.shift).toEqual(shiftOn("2026-12-20"));
    expect(hook.current.connected).toBe(true);
    expect(JSON.parse(localStorage.getItem(snapshotKey("pat")) ?? "null")).toEqual(
      shiftOn("2026-12-20"),
    );
  });

  it("shows that no shift is open yet", async () => {
    request.mockRejectedValue(new ApiError(404, { error: "No shift" }));
    const { hook } = await station();

    expect(hook.current.shift).toBeNull();
    expect(hook.current.connected).toBe(true);
  });

  it("works from the copy on the device while the server can't be reached", async () => {
    localStorage.setItem(snapshotKey("pat"), JSON.stringify(shiftOn("2026-12-20")));
    request.mockRejectedValue(new TypeError("Failed to fetch"));
    const { hook } = await station();
    await wait(5000);

    expect(hook.current.connected).toBe(false);
    expect(hook.current.shift).toEqual(shiftOn("2026-12-20"));
  });

  it("signs out when the session has ended", async () => {
    request.mockRejectedValue(new ApiError(401, { error: "Signed out" }));
    const { onSignedOut } = await station();

    expect(onSignedOut).toHaveBeenCalled();
  });

  it("says so when the shift could not be loaded for another reason", async () => {
    request.mockRejectedValue(new ApiError(400, { error: "Bad request" }));
    const { setNotice } = await station();

    expect(setNotice).toHaveBeenCalledWith("Could not load the shift. Check the connection.");
  });

  it("catches up every 30 seconds and when the device comes back online", async () => {
    const { hook } = await station();
    calls = [];

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30 * 1000);
    });
    await settle();
    expect(calls).toEqual(["flush", "GET /api/shifts?date=2026-12-20"]);

    await act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    await wait(5000);
    expect(hook.current.connected).toBe(false);
    await act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await settle();
    expect(hook.current.connected).toBe(true);
    expect(hook.current.reconnected).toBe(true);
  });

  it("applies what other stations send, loading the shift first if it isn't known yet", async () => {
    request.mockRejectedValueOnce(new ApiError(404, { error: "No shift" }));
    const { hook, handlers } = await station();
    calls = [];

    await act(() => handlers.onMessage({ type: "card", card: card(3) }));
    await settle();
    expect(calls).toEqual(["GET /api/shifts?date=2026-12-20"]);

    calls = [];
    await act(() => handlers.onMessage({ type: "card", card: card(4) }));
    expect(calls).toEqual([]);
    // Card 3 arrived while the shift was loading, so it was put back on the answer.
    expect(hook.current.shift?.cards.map((each) => each.number)).toEqual([3, 4]);
  });

  // An admin may have reopened an earlier shift, which this station must now show. See #201.
  it("asks the server which shift to show when one opens or closes", async () => {
    const { hook, handlers } = await station();
    calls = [];
    const earlier = { ...shiftOn("2026-12-19"), id: 2 };
    request.mockImplementationOnce((method, url) => {
      calls.push(`${method} ${url}`);
      return Promise.resolve(earlier);
    });

    await act(() =>
      handlers.onMessage({ type: "shift", shift: { id: 2, date: "2026-12-19", status: "open" } }),
    );
    await settle();

    expect(calls).toEqual(["GET /api/shifts?date=2026-12-20"]);
    expect(hook.current.shift?.date).toBe("2026-12-19");
  });

  it("shows the connection lost when the live socket closes, and signs out if the session ended", async () => {
    const { hook, handlers, onSignedOut } = await station();
    request.mockRejectedValueOnce(new ApiError(401, { error: "Signed out" }));

    await act(() => handlers.onClose());
    await settle();
    await wait(5000);

    expect(hook.current.connected).toBe(false);
    expect(hook.current.reconnected).toBe(false);
    expect(onSignedOut).toHaveBeenCalledOnce();
  });

  it("says nothing of a connection that returns within five seconds", async () => {
    const { hook, handlers } = await station();

    await act(() => handlers.onClose());
    // Its retry fails too, and must not leave a second warning waiting.
    await act(() => handlers.onClose());
    await wait(4900);
    expect(hook.current.connected).toBe(true);
    await act(() => handlers.onOpen());
    await settle();
    await wait(5000);

    expect(hook.current.connected).toBe(true);
    expect(hook.current.reconnected).toBe(false);
  });

  it("counts the five seconds from the first sign of trouble, not the latest", async () => {
    const { hook, handlers } = await station();
    request.mockRejectedValue(new TypeError("Failed to fetch"));

    await act(() => handlers.onClose());
    await wait(3000);
    await act(() => handlers.onClose());
    await wait(2000);

    expect(hook.current.connected).toBe(false);
  });

  it("moves to the next day at midnight, and ignores a late answer for the day before", async () => {
    vi.setSystemTime(new Date(2026, 11, 20, 23, 59, 30));
    let answerLate: (shift: ShiftWithCards) => void = () => {};
    request.mockImplementationOnce(
      (method, url) =>
        new Promise((resolve) => {
          calls.push(`${method} ${url}`);
          answerLate = resolve;
        }),
    );
    request.mockImplementation((method, url) => {
      calls.push(`${method} ${url}`);
      return Promise.resolve(shiftOn("2026-12-21"));
    });
    const { hook } = await station();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60 * 1000);
    });
    await settle();
    expect(hook.current.today).toBe("2026-12-21");
    expect(hook.current.date.current).toBe("2026-12-21");

    answerLate(shiftOn("2026-12-20"));
    await settle();
    expect(calls).toContain("GET /api/shifts?date=2026-12-21");
    expect(hook.current.shift?.date).toBe("2026-12-21");
  });
});
