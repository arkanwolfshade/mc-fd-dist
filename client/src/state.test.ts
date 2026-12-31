import { describe, expect, it } from "vitest";
import type { Card } from "../../server/cards.js";
import { ApiError, NetworkError } from "./api.js";
import type { ShiftWithCards } from "./types.js";
import {
  applyLiveMessage,
  applyToShift,
  boxesHint,
  checkBeforeDistribution,
  classifyLoadFailure,
  connectedText,
  distributionLists,
  distributionQueue,
  hasWeight,
  isoDate,
  loadsForCarts,
  mergeCard,
  movedText,
  parseLoads,
  savedShift,
  settleShiftLoad,
  shiftOnScreen,
  toggleSeniorBox,
} from "./state.js";

function card(overrides: Partial<Card>): Card {
  return {
    id: 1,
    shiftId: 1,
    number: 1,
    familySize: 3,
    arrivalMethod: "East",
    seniorBox: false,
    cheese: false,
    other: "",
    tefapBags: 1,
    tefapOverride: false,
    status: "entered",
    loads: [null, null, null],
    totalWeight: 0,
    revision: 1,
    intakeInitials: "AB",
    calledOrder: null,
    enteredBy: null,
    ...overrides,
  };
}

describe("mergeCard", () => {
  it("adds a new card and keeps the list in number order", () => {
    const merged = mergeCard([card({ id: 2, number: 5 })], card({ id: 1, number: 2 }));
    expect(merged.map((c) => c.number)).toEqual([2, 5]);
  });

  it("replaces a card with a newer revision", () => {
    const merged = mergeCard([card({ revision: 1 })], card({ revision: 2, familySize: 9 }));
    expect(merged).toHaveLength(1);
    expect(merged[0]?.familySize).toBe(9);
  });

  it("ignores an update older than the card already held", () => {
    const merged = mergeCard(
      [card({ revision: 3, familySize: 9 })],
      card({ revision: 2, familySize: 1 }),
    );
    expect(merged[0]?.familySize).toBe(9);
  });
});

describe("isoDate", () => {
  it("formats the local date with leading zeros", () => {
    expect(isoDate(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});

describe("parseLoads", () => {
  it("turns blank fields into empty loads", () => {
    expect(parseLoads(["12.5", "", " "])).toEqual([12.5, null, null]);
  });

  it("keeps a typed zero as a weight", () => {
    expect(parseLoads(["0", "", ""])).toEqual([0, null, null]);
  });
});

describe("hasWeight", () => {
  it("is false when every load is empty", () => {
    expect(hasWeight([null, null, null])).toBe(false);
  });

  it("is true when a zero was typed", () => {
    expect(hasWeight([0, null, null])).toBe(true);
  });
});

describe("distributionQueue", () => {
  it("shows only called and confirmed cards", () => {
    const queue = distributionQueue([
      card({ id: 1, number: 1, status: "entered" }),
      card({ id: 2, number: 2, status: "called" }),
      card({ id: 3, number: 3, status: "confirmed" }),
      card({ id: 4, number: 4, status: "distributed" }),
    ]);
    expect(queue.map((c) => c.number)).toEqual([2, 3]);
  });

  it("lists families in the order they were called, not by card number", () => {
    const queue = distributionQueue([
      card({ id: 1, number: 1, status: "called", calledOrder: 3 }),
      card({ id: 2, number: 2, status: "confirmed", calledOrder: 1 }),
      card({ id: 3, number: 3, status: "called", calledOrder: 2 }),
    ]);
    expect(queue.map((c) => c.number)).toEqual([2, 3, 1]);
  });

  it("puts families called before call order was kept first, by card number", () => {
    const queue = distributionQueue([
      card({ id: 1, number: 9, status: "called", calledOrder: 1 }),
      card({ id: 2, number: 7, status: "called", calledOrder: null }),
      card({ id: 3, number: 4, status: "confirmed", calledOrder: null }),
    ]);
    expect(queue.map((c) => c.number)).toEqual([4, 7, 9]);
  });

  it("queues the partner Families the front desk called back with the rest", () => {
    const queue = distributionQueue([
      card({ id: 1, number: 1, status: "called", calledOrder: 2 }),
      card({ id: 2, number: 2, status: "called", calledOrder: 1, arrivalMethod: "DD" }),
    ]);
    expect(queue.map((c) => c.number)).toEqual([2, 1]);
  });
});

// A cart without a weight stops the Family being distributed. See ADR 0039. Carts follow the
// Family's size (ADR 0045).
describe("checkBeforeDistribution", () => {
  it("stops for each shown cart without a weight", () => {
    expect(checkBeforeDistribution(card({ familySize: 12 }), [12, null, null])).toBe(
      "Weigh carts 2 and 3, then mark the Family distributed",
    );
  });

  it("ignores carts the Family does not get", () => {
    expect(checkBeforeDistribution(card({ familySize: 3 }), [8, null, null])).toBeNull();
  });

  it("does not count a typed zero as a weight", () => {
    expect(checkBeforeDistribution(card({ familySize: 3 }), [0, null, null])).toBe(
      "Weigh cart 1, then mark the Family distributed",
    );
  });

  // Extras are a reminder on the Give list now, not something to tick. See ADR 0023.
  it("asks nothing about extras once every cart is weighed", () => {
    const six = card({ familySize: 6, tefapBags: 2 });
    expect(checkBeforeDistribution(six, [5, null, null])).toBeNull();
  });

  it("ignores an override of the bags", () => {
    const overridden = card({ familySize: 3, tefapBags: 2 });
    expect(checkBeforeDistribution(overridden, [4, null, null])).toBeNull();
  });
});

describe("classifyLoadFailure", () => {
  const refused = (status: number) => new ApiError(status, {});

  it("treats 404 as no shift opened yet", () => {
    expect(classifyLoadFailure(refused(404))).toBe("no-shift");
  });

  it("signs out on 401", () => {
    expect(classifyLoadFailure(refused(401))).toBe("sign-out");
  });

  it("treats an unreachable server as offline", () => {
    expect(classifyLoadFailure(new NetworkError())).toBe("offline");
  });

  it.each([408, 429, 500, 502, 503])("treats %i as offline, as the outbox does", (status) => {
    expect(classifyLoadFailure(refused(status))).toBe("offline");
  });

  it("treats an answer that is not a shift at all, such as a captive portal's page, as offline", () => {
    expect(classifyLoadFailure(new SyntaxError("Unexpected token '<'"))).toBe("offline");
  });

  it.each([400, 403])("shows a notice for other refusals such as %i", (status) => {
    expect(classifyLoadFailure(refused(status))).toBe("notice");
  });
});

function shiftWith(cards: Card[]): ShiftWithCards {
  return { id: 1, date: "2026-11-07", status: "open", cards, returnedBatches: [] };
}

describe("applyToShift", () => {
  it("patches the shift it is given the id of", () => {
    const patched = applyToShift(shiftWith([]), 1, (shift) => ({ ...shift, status: "closed" }));
    expect(patched?.status).toBe("closed");
  });

  it("leaves a different shift untouched", () => {
    const shift = shiftWith([]);
    expect(applyToShift(shift, 2, (other) => ({ ...other, status: "closed" }))).toBe(shift);
  });

  it("passes through a station that has no shift", () => {
    expect(applyToShift(null, 1, (shift) => shift)).toBeNull();
    expect(applyToShift(undefined, 1, (shift) => shift)).toBeUndefined();
  });
});

describe("applyLiveMessage", () => {
  it("merges a card, keeping the newer revision", () => {
    const shift = shiftWith([card({ id: 1, revision: 2, familySize: 5 })]);
    const stale = applyLiveMessage(shift, {
      type: "card",
      card: card({ id: 1, revision: 1, familySize: 9 }),
    });
    expect(stale?.cards[0]?.familySize).toBe(5);

    const added = applyLiveMessage(shift, { type: "card", card: card({ id: 2, number: 2 }) });
    expect(added?.cards.map((c) => c.id)).toEqual([1, 2]);
  });

  it("keeps a deleted card in its place, marked deleted", () => {
    const shift = shiftWith([card({ id: 1 }), card({ id: 2, number: 2 })]);
    const result = applyLiveMessage(shift, {
      type: "card",
      card: card({ id: 1, revision: 2, status: "deleted" }),
    });
    expect(result?.cards.map((c) => [c.id, c.status])).toEqual([
      [1, "deleted"],
      [2, "entered"],
    ]);
  });

  it("takes the status of a shift that was closed elsewhere", () => {
    const shift = shiftWith([card({})]);
    const result = applyLiveMessage(shift, {
      type: "shift",
      shift: { id: 1, date: "2026-11-07", status: "closed" },
    });
    expect(result).toMatchObject({ status: "closed", cards: shift.cards });
  });

  it("replaces the returned batches", () => {
    const batches = [{ id: 1, shiftId: 1, weight: 12 }];
    const result = applyLiveMessage(shiftWith([]), {
      type: "batches",
      shiftId: 1,
      returnedBatches: batches,
    });
    expect(result?.returnedBatches).toEqual(batches);
  });

  it("ignores a message about another shift", () => {
    const shift = shiftWith([card({ id: 1 })]);
    expect(applyLiveMessage(shift, { type: "card", card: card({ id: 2, shiftId: 2 }) })).toBe(
      shift,
    );
    expect(applyLiveMessage(shift, { type: "batches", shiftId: 2, returnedBatches: [] })).toBe(
      shift,
    );
  });

  it("does nothing while the station has no shift", () => {
    const message = { type: "card", card: card({}) } as const;
    expect(applyLiveMessage(null, message)).toBeNull();
    expect(applyLiveMessage(undefined, message)).toBeUndefined();
  });
});

// A station shows today's shift, or an earlier one still open until it is closed. See ADR 0040.
describe("shiftOnScreen", () => {
  const earlier = shiftWith([]); // 2026-11-07

  it("shows an earlier shift while it is still open", () => {
    expect(shiftOnScreen(earlier, "2026-11-08")).toBe(earlier);
  });

  it("shows no shift once the earlier one closes, so today's can open", () => {
    expect(shiftOnScreen({ ...earlier, status: "closed" }, "2026-11-08")).toBeNull();
  });

  it("keeps today's shift when it closes", () => {
    const closed = { ...earlier, status: "closed" as const };
    expect(shiftOnScreen(closed, "2026-11-07")).toBe(closed);
  });

  it("passes on a shift not loaded or not opened", () => {
    expect(shiftOnScreen(undefined, "2026-11-08")).toBeUndefined();
    expect(shiftOnScreen(null, "2026-11-08")).toBeNull();
  });
});

describe("savedShift", () => {
  const stored = (value: string | null) => ({ getItem: () => value });

  it("returns the shift saved for the same date", () => {
    const shift = shiftWith([card({})]);
    expect(savedShift(stored(JSON.stringify(shift)), "shift:pat", "2026-11-07")).toEqual(shift);
  });

  it("ignores a shift saved for another date", () => {
    const shift = shiftWith([card({})]);
    expect(savedShift(stored(JSON.stringify(shift)), "shift:pat", "2026-11-08")).toBeUndefined();
  });

  it("returns nothing when nothing was saved", () => {
    expect(savedShift(stored(null), "shift:pat", "2026-11-07")).toBeUndefined();
  });

  it("returns nothing when the saved copy is damaged", () => {
    expect(savedShift(stored("{not json"), "shift:pat", "2026-11-07")).toBeUndefined();
  });

  it("reads the key it is given", () => {
    const keys: string[] = [];
    savedShift(
      {
        getItem: (key) => {
          keys.push(key);
          return null;
        },
      },
      "shift:pat",
      "2026-11-07",
    );
    expect(keys).toEqual(["shift:pat"]);
  });
});

describe("toggleSeniorBox", () => {
  it("ticks the Senior Box without offering Cheese yet", () => {
    expect(toggleSeniorBox({ seniorBox: false, cheese: false })).toEqual({
      seniorBox: true,
      cheese: false,
    });
  });

  it("clears Cheese along with the Senior Box", () => {
    expect(toggleSeniorBox({ seniorBox: true, cheese: true })).toEqual({
      seniorBox: false,
      cheese: false,
    });
  });

  it("leaves Cheese off when the Senior Box goes and Cheese was never ticked", () => {
    expect(toggleSeniorBox({ seniorBox: true, cheese: false })).toEqual({
      seniorBox: false,
      cheese: false,
    });
  });
});

describe("boxesHint", () => {
  it("says why Cheese is off until the Senior Box is ticked", () => {
    expect(boxesHint({ seniorBox: false })).toBe("Cheese comes only with a senior box.");
  });

  it("says nothing once both buttons can be tapped", () => {
    expect(boxesHint({ seniorBox: true })).toBeNull();
  });

  it("says why both are off for a Door Dash Family", () => {
    expect(boxesHint({ seniorBox: false, noSeniorBox: true })).toBe(
      "Door Dash Families don't get a Senior Box.",
    );
  });
});

describe("loadsForCarts", () => {
  it("reads a weight for each cart the Family has", () => {
    expect(loadsForCarts(["12.5", "8", ""], 2)).toEqual([12.5, 8, null]);
  });

  it("drops weights typed for carts the Family no longer has", () => {
    expect(loadsForCarts(["12.5", "8", "3"], 1)).toEqual([12.5, null, null]);
  });

  it("treats blank fields as no weight", () => {
    expect(loadsForCarts(["", " ", ""], 3)).toEqual([null, null, null]);
  });

  it("keeps no weights for a Family with no carts", () => {
    expect(loadsForCarts(["5", "", ""], 0)).toEqual([null, null, null]);
  });
});

describe("movedText", () => {
  it.each([
    ["distributed", "returns the card to Confirmed"],
    ["confirmed", "is no longer in this list, and your correction is not saved yet"],
    ["deleted", "was deleted, so your correction can't be saved"],
  ] as const)("says what a card now %s means for the correction", (status, text) => {
    expect(movedText({ number: 7, status })).toContain(text);
  });
});

describe("distributionLists", () => {
  const cards = [
    card({ id: 1, number: 1, status: "entered" }),
    card({ id: 2, number: 2, status: "called" }),
    card({ id: 3, number: 3, status: "confirmed" }),
    card({ id: 4, number: 4, status: "distributed" }),
    card({ id: 5, number: 5, status: "left" }),
    card({ id: 6, number: 6, status: "distributed", arrivalMethod: "DD", intakeInitials: null }),
    card({ id: 7, number: 7, status: "distributed", arrivalMethod: "HH", intakeInitials: null }),
    card({ id: 8, number: 8, status: "deleted" }),
    card({ id: 9, number: 9, status: "deleted", arrivalMethod: "DD", intakeInitials: null }),
    // Entered at the front desk, so they are listed with the rest. See ADR 0060.
    card({ id: 10, number: 10, status: "distributed", arrivalMethod: "DD", intakeInitials: "AB" }),
    card({ id: 11, number: 11, status: "deleted", arrivalMethod: "HH", intakeInitials: "AB" }),
  ];
  const numbers = (list: Card[]) => list.map((c) => c.number);

  it("queues the families called or confirmed", () => {
    expect(numbers(distributionLists(cards).queue)).toEqual([2, 3]);
  });

  it("lists distributed families, leaving partner cards entered here to their own panel", () => {
    expect(numbers(distributionLists(cards).done)).toEqual([4, 10]);
  });

  it("lists the families who left", () => {
    expect(numbers(distributionLists(cards).left)).toEqual([5]);
  });

  it("lists deleted cards apart, leaving partner cards entered here to their own panel", () => {
    expect(numbers(distributionLists(cards).deleted)).toEqual([8, 11]);
  });

  it("keeps a card being corrected in the list where its form is open", () => {
    const lists = distributionLists(
      cards,
      new Map([
        [2, "queue"],
        [3, "done"],
        [4, "queue"],
      ]),
    );
    expect(new Set(numbers(lists.shownQueue))).toEqual(new Set([2, 3, 4]));
    expect(numbers(lists.shownDone)).toEqual([3, 4, 10]);
    // The counts are still of the cards that belong there.
    expect(numbers(lists.queue)).toEqual([2, 3]);
    expect(numbers(lists.done)).toEqual([4, 10]);
  });

  it("finds the families still to be served or corrected at the end of a shift", () => {
    expect(numbers(distributionLists(cards).unserved)).toEqual([1, 2, 3]);
  });

  it("is empty for a shift with no cards", () => {
    expect(distributionLists([])).toEqual({
      queue: [],
      shownQueue: [],
      done: [],
      shownDone: [],
      left: [],
      deleted: [],
      unserved: [],
    });
  });
});

describe("settleShiftLoad", () => {
  it("keeps a change heard while the shift was loading, when the answer is the older", () => {
    const loaded = shiftWith([card({ id: 1, number: 1 })]);
    const heard = [{ type: "card" as const, card: card({ id: 2, number: 2 }) }];

    expect(settleShiftLoad(loaded, heard).cards.map((c) => c.number)).toEqual([1, 2]);
  });

  it("does not let an older change undo a newer answer", () => {
    const loaded = shiftWith([card({ id: 1, revision: 5, familySize: 7 })]);
    const heard = [{ type: "card" as const, card: card({ id: 1, revision: 4, familySize: 2 }) }];

    expect(settleShiftLoad(loaded, heard).cards[0]?.familySize).toBe(7);
  });

  it("marks a card deleted while the shift was loading", () => {
    const loaded = shiftWith([card({ id: 1 }), card({ id: 2, number: 2 })]);
    const heard = [
      { type: "card" as const, card: card({ id: 1, revision: 2, status: "deleted" as const }) },
    ];

    expect(settleShiftLoad(loaded, heard).cards.map((c) => c.status)).toEqual([
      "deleted",
      "entered",
    ]);
  });

  it("keeps a shift closed while it was loading, and the returned items entered", () => {
    const loaded = shiftWith([]);
    const heard = [
      { type: "shift" as const, shift: { id: 1, date: "2026-11-07", status: "closed" as const } },
      {
        type: "batches" as const,
        shiftId: 1,
        returnedBatches: [{ id: 1, shiftId: 1, weight: 12 }],
      },
    ];

    const settled = settleShiftLoad(loaded, heard);

    expect(settled.status).toBe("closed");
    expect(settled.returnedBatches).toHaveLength(1);
  });

  it("is the answer itself when nothing was heard", () => {
    const loaded = shiftWith([card({})]);
    expect(settleShiftLoad(loaded, [])).toBe(loaded);
  });
});

describe("connectedText", () => {
  it("says how many devices are connected to an account", () => {
    expect(connectedText(0)).toBe("Not connected");
    expect(connectedText(1)).toBe("Connected: 1 device");
    expect(connectedText(2)).toBe("Connected: 2 devices");
  });
});
