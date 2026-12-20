// @vitest-environment happy-dom
import { act } from "preact/test-utils";
import { describe, expect, it } from "vitest";
import { renderHook } from "./test-support.js";
import type { Card, ShiftWithCards } from "./types.js";
import { useShiftState } from "./useShiftState.js";

const SHIFT = {
  id: 1,
  date: "2026-12-20",
  status: "open",
  cards: [],
  returnedBatches: [],
} as unknown as ShiftWithCards;

function card(number: number, revision = 1): Card {
  return { id: number, shiftId: 1, number, revision, status: "entered" } as Card;
}

function numbers(shift: ShiftWithCards | null | undefined) {
  return shift?.cards.map((each) => `${each.number}@${each.revision}`);
}

async function loaded() {
  const hook = await renderHook(() => useShiftState());
  await act(() => hook.current.setShift(SHIFT));
  return hook;
}

describe("useShiftState", () => {
  it("applies the changes made here and those heard from other stations", async () => {
    const hook = await loaded();

    await act(() => hook.current.applyCard(card(4)));
    await act(() => hook.current.change({ type: "shift", shift: { ...SHIFT, status: "closed" } }));

    expect(numbers(hook.current.shift)).toEqual(["4@1"]);
    expect(hook.current.shift?.status).toBe("closed");
    expect(hook.current.latestShift.current).toBe(hook.current.shift);
  });

  it("puts back on a reload's answer the changes made while it waited", async () => {
    const hook = await loaded();
    const reload = hook.current.startReload();

    await act(() => hook.current.applyCard(card(5)));
    // The answer was read before card 5 was saved, so it does not have it.
    await act(() => reload.settle(SHIFT));
    reload.finish();

    expect(numbers(hook.current.shift)).toEqual(["5@1"]);
  });

  it("puts back only the changes made after each reload began", async () => {
    const hook = await loaded();
    const first = hook.current.startReload();
    await act(() => hook.current.change({ type: "shift", shift: { ...SHIFT, status: "closed" } }));
    const second = hook.current.startReload();
    await act(() => hook.current.applyCard(card(7)));

    await act(() => first.settle(SHIFT));
    first.finish();
    expect(hook.current.shift?.status).toBe("closed");
    expect(numbers(hook.current.shift)).toEqual(["7@1"]);

    // The second answer was read after the shift was closed, and it was reopened since. A shift's
    // status has no revision, so putting the closing back on top would wrongly close it again.
    await act(() => second.settle({ ...SHIFT, status: "open" }));
    second.finish();
    expect(hook.current.shift?.status).toBe("open");
    expect(numbers(hook.current.shift)).toEqual(["7@1"]);
  });

  it("puts nothing back once no reload is waiting", async () => {
    const hook = await loaded();
    const first = hook.current.startReload();
    await act(() => hook.current.applyCard(card(8)));
    first.finish();

    const second = hook.current.startReload();
    await act(() => second.settle(SHIFT));
    second.finish();

    expect(numbers(hook.current.shift)).toEqual([]);
  });
});
