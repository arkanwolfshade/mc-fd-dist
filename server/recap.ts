import { toCsv } from "./csv.js";
import { shiftSummary } from "./summary.js";
import type { SummaryCard } from "./summary.js";

export interface RecapShift {
  date: string;
  status: string;
  cards: readonly SummaryCard[];
  returnedBatches: readonly { weight: number }[];
}

// The columns of the food bank's "Daily Numbers Recap" sheet, in its order.
const TITLE = ["Daily Numbers Recap", "", "", "", "", "Month"];
const COLUMNS = ["Date", "Families", "Bags", "Total Weight", "Avg Weight", "Senior", "Returned"];
const BLANK = ["", "", "", "", ""];
export const DAY_MS = 24 * 60 * 60 * 1000;

// Every column after Date, for one day or for the whole range. Weights are rounded only here.
function figures(shifts: readonly RecapShift[], averagePlaces: number) {
  const { families, tefapBags, weight, seniorBoxes, returnedWeight } = shiftSummary(
    shifts.flatMap((shift) => shift.cards),
    shifts.flatMap((shift) => shift.returnedBatches),
  );
  return [
    families.total,
    tefapBags,
    Math.round(weight.total),
    families.total === 0 ? "" : (weight.total / families.total).toFixed(averagePlaces),
    seniorBoxes,
    Math.round(returnedWeight),
  ];
}

// One row for each calendar day from `from` to `to`. An open shift's numbers are not final,
// so its day is left blank and out of the Total row; a day with no shift is marked "x".
export function dailyRecapCsv(from: string, to: string, shifts: readonly RecapShift[]): string {
  const byDate = new Map(shifts.map((shift) => [shift.date, shift]));
  const rows: (string | number)[][] = [];
  const end = Date.parse(to);
  for (let time = Date.parse(from); time <= end; time += DAY_MS) {
    const day = new Date(time);
    const shift = byDate.get(day.toISOString().slice(0, 10));
    let values: (string | number)[] = ["x", ...BLANK];
    if (shift) values = shift.status === "closed" ? figures([shift], 0) : ["", ...BLANK];
    rows.push([day.getUTCDate(), ...values]);
  }
  const closed = shifts.filter((shift) => shift.status === "closed");
  const month = new Date(from).toLocaleString("en-US", { month: "long", timeZone: "UTC" });
  return toCsv([...TITLE, month], [COLUMNS, ...rows, ["Total", ...figures(closed, 1)]]);
}
