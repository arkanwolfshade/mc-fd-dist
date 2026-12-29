import { describe, expect, it } from "vitest";
import {
  arrivalLabel,
  bagsAfter,
  breaksDoorDashRule,
  canChangeStatus,
  cartCount,
  cartsShown,
  enteredServed,
  getsExtras,
  isLateCallBack,
  isPartnerMethod,
  missesOtherText,
  normalizeInitials,
  overrideAfter,
  tefapBags,
} from "./rules.js";

describe("TEFAP bags after a change", () => {
  const bySize = { familySize: 3, tefapBags: 1, tefapOverride: false };
  const byHand = { familySize: 3, tefapBags: 2, tefapOverride: true };

  it("follows the family size while the bags are not set by hand", () => {
    expect(bagsAfter(bySize, { familySize: 9 })).toBe(3);
    expect(overrideAfter(bySize, { familySize: 9 })).toBe(false);
  });

  it("keeps bags set by hand when the family size changes", () => {
    expect(bagsAfter(byHand, { familySize: 9 })).toBe(2);
    expect(overrideAfter(byHand, { familySize: 9 })).toBe(true);
  });

  it("sets the bags by hand when a number is given", () => {
    expect(bagsAfter(bySize, { tefapBags: 0 })).toBe(0);
    expect(overrideAfter(bySize, { tefapBags: 0 })).toBe(true);
  });

  it("goes back to the size rule when the bags are set to null", () => {
    expect(bagsAfter(byHand, { tefapBags: null, familySize: 9 })).toBe(3);
    expect(overrideAfter(byHand, { tefapBags: null })).toBe(false);
  });
});

// The food bank's table in issue #109. See ADR 0045.
describe("cartCount", () => {
  it.each([
    [1, 1],
    [2, 1],
    [3, 1],
    [4, 1],
    [5, 1],
    [6, 1],
    [7, 1],
    [8, 2],
    [9, 2],
    [10, 2],
    [11, 2],
    [12, 3],
    [13, 3],
    [14, 3],
  ])("gives a Family of %i people %i carts", (familySize, carts) => {
    expect(cartCount({ familySize })).toBe(carts);
  });

  it("ignores TEFAP bags set by hand", () => {
    const card = { familySize: 2, tefapBags: 3 };
    expect(cartCount(card)).toBe(1);
  });
});

describe("cartsShown", () => {
  it.each([
    ["the carts of its size when nothing is weighed", 8, [null, null, null], 2],
    ["the carts of its size when only some are weighed", 12, [68, null, null], 3],
    ["a cart weighed before the Family was corrected to fewer", 3, [68, 94, null], 2],
    ["every cart up to the last one weighed", 3, [68, null, 50], 3],
  ])("gives %s", (_what, familySize, loads, carts) => {
    expect(cartsShown({ familySize, loads })).toBe(carts);
  });
});

describe("getsExtras", () => {
  it.each([
    [1, false],
    [2, false],
    [3, false],
    [4, false],
    [5, false],
    [6, true],
    [7, true],
    [8, false],
    [9, true],
    [10, true],
    [11, true],
    [12, false],
    [13, true],
    [14, true],
  ])("for a Family of %i is %s", (familySize, expected) => {
    expect(getsExtras(familySize)).toBe(expected);
  });
});

describe("partner methods", () => {
  it("marks Door Dash and Helping Hands as partners", () => {
    expect(isPartnerMethod("DD")).toBe(true);
    expect(isPartnerMethod("HH")).toBe(true);
    expect(isPartnerMethod("Walk")).toBe(false);
  });

  it("names partners in full", () => {
    expect(arrivalLabel("DD")).toBe("Door Dash");
    expect(arrivalLabel("HH")).toBe("Helping Hands");
  });

  it("tells a partner Family entered already served from one the front desk entered", () => {
    expect(enteredServed({ arrivalMethod: "DD", intakeInitials: null })).toBe(true);
    expect(enteredServed({ arrivalMethod: "DD", intakeInitials: "AB" })).toBe(false);
    // From before intake initials were kept.
    expect(enteredServed({ arrivalMethod: "Walk", intakeInitials: null })).toBe(false);
  });

  it("gives a Door Dash Family no Senior Box, and leaves Helping Hands alone", () => {
    expect(breaksDoorDashRule({ arrivalMethod: "DD", seniorBox: true })).toBe(true);
    expect(breaksDoorDashRule({ arrivalMethod: "DD", seniorBox: false })).toBe(false);
    expect(breaksDoorDashRule({ arrivalMethod: "HH", seniorBox: true })).toBe(false);
    expect(breaksDoorDashRule({ arrivalMethod: "Walk", seniorBox: true })).toBe(false);
  });
});

describe("Other as a location or transport", () => {
  it("is a walk-in method, shown as Other", () => {
    expect(isPartnerMethod("Other")).toBe(false);
    expect(arrivalLabel("Other")).toBe("Other");
  });

  it("needs the Other box filled in", () => {
    expect(missesOtherText({ arrivalMethod: "Other", other: "" })).toBe(true);
    expect(missesOtherText({ arrivalMethod: "Other", other: "   " })).toBe(true);
    expect(missesOtherText({ arrivalMethod: "Other", other: "Taxi" })).toBe(false);
    expect(missesOtherText({ arrivalMethod: "Walk", other: "" })).toBe(false);
  });
});

describe("normalizeInitials", () => {
  it("accepts 2 to 4 letters and stores them in capitals", () => {
    expect(normalizeInitials("ab")).toBe("AB");
    expect(normalizeInitials(" jqp ")).toBe("JQP");
    expect(normalizeInitials("ABCD")).toBe("ABCD");
  });

  it("refuses anything else", () => {
    expect(normalizeInitials("A")).toBeNull();
    expect(normalizeInitials("ABCDE")).toBeNull();
    expect(normalizeInitials("A1")).toBeNull();
    expect(normalizeInitials("")).toBeNull();
  });
});

describe("tefapBags", () => {
  it.each([
    [1, 1],
    [4, 1],
    [5, 2],
    [8, 2],
    [9, 3],
    [20, 3],
  ])("gives a family of %i people %i bags", (familySize, bags) => {
    expect(tefapBags(familySize)).toBe(bags);
  });
});

// The front desk has no screen for a day that is over. See the amendment to ADR 0040.
describe("isLateCallBack", () => {
  it("is distribution calling back a card still waiting, and nothing else", () => {
    expect(isLateCallBack("distribution", "entered", "called")).toBe(true);
    expect(isLateCallBack("distribution", "entered", "confirmed")).toBe(false);
    expect(isLateCallBack("distribution", "called", "entered")).toBe(false);
    expect(isLateCallBack("distribution", "deleted", "called")).toBe(false);
    expect(isLateCallBack("distribution", "entered", undefined)).toBe(false);
    expect(isLateCallBack("display", "entered", "called")).toBe(false);
  });
});

describe("canChangeStatus", () => {
  it("lets the front desk call a family forward", () => {
    expect(canChangeStatus("front_desk", "entered", "called")).toBe(true);
  });

  it("lets the front desk undo a call", () => {
    expect(canChangeStatus("front_desk", "called", "entered")).toBe(true);
  });

  it("stops the front desk confirming or distributing", () => {
    expect(canChangeStatus("front_desk", "called", "confirmed")).toBe(false);
    expect(canChangeStatus("front_desk", "confirmed", "distributed")).toBe(false);
  });

  it("lets distribution move a called card forward through each step", () => {
    expect(canChangeStatus("distribution", "called", "confirmed")).toBe(true);
    expect(canChangeStatus("distribution", "confirmed", "distributed")).toBe(true);
  });

  it("lets distribution step back one to correct a mistake", () => {
    expect(canChangeStatus("distribution", "distributed", "confirmed")).toBe(true);
    expect(canChangeStatus("distribution", "confirmed", "called")).toBe(true);
  });

  it("stops distribution acting on a card that has not been called", () => {
    expect(canChangeStatus("distribution", "entered", "called")).toBe(false);
    expect(canChangeStatus("distribution", "entered", "confirmed")).toBe(false);
  });

  it("does not allow skipping a step", () => {
    expect(canChangeStatus("distribution", "called", "distributed")).toBe(false);
    expect(canChangeStatus("admin", "entered", "confirmed")).toBe(false);
  });

  it("lets distribution record that a family left without food, at any point before serving", () => {
    expect(canChangeStatus("distribution", "entered", "left")).toBe(true);
    expect(canChangeStatus("distribution", "called", "left")).toBe(true);
    expect(canChangeStatus("distribution", "confirmed", "left")).toBe(true);
    expect(canChangeStatus("admin", "entered", "left")).toBe(true);
  });

  it("does not let a served family be recorded as leaving without food", () => {
    expect(canChangeStatus("distribution", "distributed", "left")).toBe(false);
    expect(canChangeStatus("admin", "distributed", "left")).toBe(false);
  });

  it("keeps leaving without food out of the front desk's hands", () => {
    expect(canChangeStatus("front_desk", "entered", "left")).toBe(false);
    expect(canChangeStatus("front_desk", "left", "entered")).toBe(false);
  });

  it("undoes leaving without food by returning the card to the front desk", () => {
    expect(canChangeStatus("distribution", "left", "entered")).toBe(true);
    expect(canChangeStatus("admin", "left", "entered")).toBe(true);
  });

  // Otherwise distribution could put a card in its own queue that the front desk never called.
  it("does not let undoing it skip calling the family forward", () => {
    expect(canChangeStatus("distribution", "left", "called")).toBe(false);
    expect(canChangeStatus("admin", "left", "called")).toBe(false);
    expect(canChangeStatus("distribution", "left", "distributed")).toBe(false);
  });

  // A deleted card is kept as a record only (ADR 0050): no role moves it, and nothing moves to it.
  it("lets no one move a deleted card, or move a card to deleted", () => {
    for (const role of ["front_desk", "distribution", "admin"] as const) {
      expect(canChangeStatus(role, "deleted", "entered")).toBe(false);
      expect(canChangeStatus(role, "deleted", "left")).toBe(false);
      expect(canChangeStatus(role, "entered", "deleted")).toBe(false);
      expect(canChangeStatus(role, "left", "deleted")).toBe(false);
    }
  });

  it("lets an admin make any single step", () => {
    expect(canChangeStatus("admin", "entered", "called")).toBe(true);
    expect(canChangeStatus("admin", "called", "confirmed")).toBe(true);
    expect(canChangeStatus("admin", "distributed", "confirmed")).toBe(true);
  });
});
