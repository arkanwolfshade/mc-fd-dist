import { describe, expect, it } from "vitest";
import { dailyRecapCsv } from "./recap.js";
import type { SummaryCard } from "./summary.js";

function card(overrides: Partial<SummaryCard> = {}): SummaryCard {
  return {
    arrivalMethod: "Walk",
    seniorBox: false,
    cheese: false,
    tefapBags: 1,
    status: "distributed",
    loads: [null, null, null],
    ...overrides,
  };
}

function shift(date: string, cards: SummaryCard[] = [], returned: number[] = []) {
  return { date, status: "closed", cards, returnedBatches: returned.map((weight) => ({ weight })) };
}

// The lines below the title and column names: one per day, then the Total row.
function body(...args: Parameters<typeof dailyRecapCsv>): string[] {
  return dailyRecapCsv(...args)
    .split("\r\n")
    .slice(2, -1);
}

describe("dailyRecapCsv", () => {
  it("lays out the title, column names, an x for each day without a shift and a Total row", () => {
    expect(dailyRecapCsv("2026-11-01", "2026-11-02", [])).toBe(
      "Daily Numbers Recap,,,,,Month,November\r\n" +
        "Date,Families,Bags,Total Weight,Avg Weight,Senior,Returned\r\n" +
        "1,x,,,,,\r\n" +
        "2,x,,,,,\r\n" +
        "Total,0,0,0,,0,0\r\n",
    );
  });

  it("counts partner Families but not those who left, with gross weight and returns apart", () => {
    const cards = [
      card({ seniorBox: true, tefapBags: 2, loads: [50.25, 30, null] }),
      card({ arrivalMethod: "DD", loads: [20.5, null, null] }),
      card({ status: "left", tefapBags: 5 }),
    ];
    expect(body("2026-11-02", "2026-11-02", [shift("2026-11-02", cards, [12.6])])).toEqual([
      "2,2,3,101,50,1,13",
      "Total,2,3,101,50.4,1,13",
    ]);
  });

  it("leaves an open shift's day blank and out of the totals", () => {
    const closed = shift("2026-11-02", [card({ loads: [40, null, null] })]);
    const open = { ...shift("2026-11-03", [card({ loads: [99, null, null] })]), status: "open" };
    expect(body("2026-11-02", "2026-11-03", [closed, open])).toEqual([
      "2,1,1,40,40,0,0",
      "3,,,,,,",
      "Total,1,1,40,40.0,0,0",
    ]);
  });

  it("totals the exact weights and rounds only once", () => {
    const days = ["2026-11-02", "2026-11-03"].map((date) =>
      shift(date, [card({ loads: [10.4, null, null] })], [0.4]),
    );
    expect(body("2026-11-02", "2026-11-03", days)).toEqual([
      "2,1,1,10,10,0,0",
      "3,1,1,10,10,0,0",
      "Total,2,2,21,10.4,0,1",
    ]);
  });

  it("leaves the average blank for a shift that served no Families", () => {
    expect(body("2026-11-02", "2026-11-02", [shift("2026-11-02")])).toEqual([
      "2,0,0,0,,0,0",
      "Total,0,0,0,,0,0",
    ]);
  });

  it("has a row for each real date, named after the month the range starts in", () => {
    const csv = dailyRecapCsv("2028-02-28", "2028-03-01", []);
    expect(csv.split("\r\n")[0]).toBe("Daily Numbers Recap,,,,,Month,February");
    expect(body("2028-02-28", "2028-03-01", []).map((line) => line.split(",")[0])).toEqual([
      "28",
      "29",
      "1",
      "Total",
    ]);
  });
});
