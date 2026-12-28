import type { Database } from "better-sqlite3";
import { toCsv } from "./csv.js";
import { DAY_MS } from "./recap.js";

export interface AuditEntry {
  id: number;
  at: number;
  actor: string;
  action: string;
  detail: string;
}

export const AUTOMATIC_ACTOR = "automatic";

// The actor is a station or admin username. Shared logins cannot identify a person,
// as ADR 0007 records. Never pass passwords in the detail.
export function recordAudit(
  db: Database,
  entry: { at: number; actor: string; action: string; detail?: object },
): void {
  db.prepare("INSERT INTO audit_log (at, actor, action, detail) VALUES (?, ?, ?, ?)").run(
    entry.at,
    entry.actor,
    entry.action,
    JSON.stringify(entry.detail ?? {}),
  );
}

export function listAudit(db: Database, limit: number): AuditEntry[] {
  return db
    .prepare("SELECT id, at, actor, action, detail FROM audit_log ORDER BY id DESC LIMIT ?")
    .all(limit) as AuditEntry[];
}

// Every change made from the first day to the last, oldest first. The days are the food bank's own,
// so the query takes one more at each end and the local clock decides.
export function activityCsv(
  db: Database,
  from: string,
  to: string,
  timeZone: string | undefined,
): string {
  // Swedish writes a date and time as 2026-12-28 08:57:11.
  const clock = new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    dateStyle: "short",
    timeStyle: "medium",
  });
  const entries = db
    .prepare(
      "SELECT id, at, actor, action, detail FROM audit_log WHERE at >= ? AND at < ? ORDER BY id",
    )
    .all(Date.parse(from) - DAY_MS, Date.parse(to) + 2 * DAY_MS) as AuditEntry[];
  const rows = entries
    .map(({ at, actor, action, detail }) => [...clock.format(at).split(" "), actor, action, detail])
    .filter(([date = ""]) => date >= from && date <= to);
  return toCsv(["date", "time", "username", "action", "details"], rows);
}
