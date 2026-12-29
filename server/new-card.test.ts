import { describe, expect, it } from "vitest";
import type { Account } from "./accounts.js";
import { newCardFrom } from "./card-routes.js";
import type { Loads, NewCard } from "./cards.js";

const frontDesk: Account = { id: 1, username: "front-desk", role: "front_desk" };
const distribution: Account = { id: 2, username: "distribution", role: "distribution" };
const admin: Account = { id: 3, username: "pat", role: "admin" };

const WALK_IN: NewCard = {
  clientId: "c1",
  number: 1,
  familySize: 3,
  arrivalMethod: "Walk",
  seniorBox: false,
  cheese: false,
  other: "",
  intakeInitials: "ab",
  status: "entered",
};

// The route's schema also drops unknown fields. These tests hold the handler's own layer in
// place, so that removing the schema's strictness one day does not open the status to requests.
describe("newCardFrom", () => {
  it("builds the card from the allowed fields only", () => {
    const body = { ...WALK_IN, status: "distributed", revision: 9, id: 4 } as NewCard;
    const input = newCardFrom(frontDesk, body);
    expect(input).toMatchObject({ status: "entered", intakeInitials: "AB" });
    expect(input).not.toHaveProperty("revision");
    expect(input).not.toHaveProperty("id");
  });

  it("queues a partner Family entered at the front desk, with the intake initials", () => {
    const input = newCardFrom(frontDesk, { ...WALK_IN, arrivalMethod: "DD" });
    expect(input).toMatchObject({ status: "entered", intakeInitials: "AB" });
  });

  // An admin uses both stations' forms. Only the front desk's gives initials.
  it("tells an admin's two forms apart by the intake initials", () => {
    const partner = { ...WALK_IN, arrivalMethod: "HH" } as NewCard;
    expect(newCardFrom(admin, partner)).toMatchObject({ status: "entered" });
    const { intakeInitials: _none, ...served } = { ...partner, loads: [10, null, null] as Loads };
    expect(newCardFrom(admin, served)).toMatchObject({ status: "distributed" });
  });

  it("starts a partner Family entered by distribution as distributed, whatever status is sent", () => {
    const body = {
      ...WALK_IN,
      arrivalMethod: "DD",
      intakeInitials: undefined,
      status: "entered",
      loads: [10, null, null],
    } as NewCard;
    expect(newCardFrom(distribution, body)).toMatchObject({ status: "distributed" });
  });

  it("refuses a request the role may not make", () => {
    expect(newCardFrom(distribution, WALK_IN)).toEqual({
      code: 403,
      error: "Walk-in Families are entered at the front desk",
    });
    expect(newCardFrom(frontDesk, { ...WALK_IN, loads: [10, null, null] })).toMatchObject({
      code: 403,
    });
  });

  it("refuses initials that are not 2 to 4 letters", () => {
    expect(newCardFrom(frontDesk, { ...WALK_IN, intakeInitials: "A1" })).toMatchObject({
      code: 400,
    });
  });

  it("refuses a Senior Box for a Door Dash Family, but not for Helping Hands", () => {
    const body = {
      ...WALK_IN,
      arrivalMethod: "DD",
      intakeInitials: undefined,
      seniorBox: true,
      loads: [10, null, null],
    } as NewCard;
    expect(newCardFrom(distribution, body)).toEqual({
      code: 400,
      error: "Door Dash Families don't get a Senior Box",
    });
    expect(newCardFrom(distribution, { ...body, arrivalMethod: "HH" })).toMatchObject({
      status: "distributed",
      seniorBox: true,
    });
  });

  it("refuses Other as the location or transport with nothing in the Other box", () => {
    expect(newCardFrom(frontDesk, { ...WALK_IN, arrivalMethod: "Other", other: " " })).toEqual({
      code: 400,
      error: "Describe the Family's location or transport in Note for distribution",
    });
    expect(
      newCardFrom(frontDesk, { ...WALK_IN, arrivalMethod: "Other", other: "Taxi" }),
    ).toMatchObject({ status: "entered", other: "Taxi" });
  });

  it("treats Other as a walk-in Family, entered at the front desk", () => {
    expect(
      newCardFrom(distribution, { ...WALK_IN, arrivalMethod: "Other", other: "Taxi" }),
    ).toMatchObject({ code: 403 });
  });

  it("refuses Cheese without a Senior Box before it looks at anything else", () => {
    expect(newCardFrom(distribution, { ...WALK_IN, cheese: true })).toMatchObject({
      code: 400,
      error: "Cheese comes only with a senior box",
    });
  });
});
