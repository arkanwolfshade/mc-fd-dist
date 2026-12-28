import { useEffect, useState } from "preact/hooks";
import type { AdminAccountListing, Role } from "../../server/accounts.js";
import type { AuditEntry } from "../../server/audit.js";
import type { ShiftSummary } from "../../server/summary.js";
import { api, ApiError, errorText } from "./api.js";
import { ConfirmButton, ErrorMessage, ScreenReaderText } from "./Controls.js";
import { HelpPopout } from "./HelpPopout.js";
import { connectedText, dayInWords, isoDate } from "./state.js";
import type { Identity, Shift } from "./types.js";

// Keeps the connected devices current. While offline, a failed refresh is left to the next one:
// the station already says that it is offline.
const ACCOUNTS_REFRESH_MS = 15 * 1000;

// The roles an admin can give a new account, in the order the form lists them.
const ROLE_OPTIONS: { role: Role; label: string }[] = [
  { role: "front_desk", label: "Front desk" },
  { role: "distribution", label: "Distribution" },
  { role: "display", label: "Wall display" },
  { role: "admin", label: "Admin" },
];

function roleLabel(role: Role): string {
  return ROLE_OPTIONS.find((option) => option.role === role)?.label ?? role;
}

export function Admin(props: { identity: Identity }) {
  const [activityVersion, setActivityVersion] = useState(0);
  const refreshActivity = () => setActivityVersion((version) => version + 1);

  return (
    <div class="columns">
      <Reports onChanged={refreshActivity} />
      <Accounts identity={props.identity} onChanged={refreshActivity} />
      <Activity version={activityVersion} />
    </div>
  );
}

interface Report {
  shifts: (Shift & { summary: ShiftSummary })[];
  totals: ShiftSummary;
}

// The combined totals and each shift in the range, with a button to close or reopen it.
function ReportResults(props: { report: Report; onChange: (url: string) => void }) {
  const { report, onChange } = props;
  return (
    <>
      <p class="report-combined">
        <strong>All shifts in range:</strong> {report.totals.families.total}{" "}
        {report.totals.families.total === 1 ? "family" : "families"} · {report.totals.weight.total}{" "}
        lb · {report.totals.returnedWeight} lb returned · {report.totals.netWeight} lb net ·{" "}
        {report.totals.tefapBags} TEFAP bags · {report.totals.seniorBoxes} senior boxes ·{" "}
        {report.totals.cheese} cheese · {report.totals.families.left} left without food
      </p>
      {report.shifts.length === 0 && <p class="notice">No shifts in that range.</p>}
      <ul class="cards">
        {report.shifts.map((shift) => {
          // With the year, since a range can cross one; the stations leave it out.
          const day = `${dayInWords(shift.date)}, ${shift.date.slice(0, 4)}`;
          const families = shift.summary.families.total;
          return (
            <li key={shift.id}>
              <span class="who">
                <strong>{day}</strong>
                <span class="details">
                  {families} {families === 1 ? "family" : "families"} · {shift.summary.netWeight} lb
                  net
                </span>
              </span>
              <span class="status">{shift.status === "closed" ? "Closed" : "Open"}</span>
              {shift.status === "closed" ? (
                <button onClick={() => onChange(`/api/admin/shifts/${shift.id}/reopen`)}>
                  Reopen<ScreenReaderText> the shift on {day}</ScreenReaderText>
                </button>
              ) : (
                <button onClick={() => onChange(`/api/shifts/${shift.id}/close`)}>
                  Close<ScreenReaderText> the shift on {day}</ScreenReaderText>
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Reports(props: { onChanged: () => void }) {
  // Initializers run once, so the dates are read on the first render only.
  const [from, setFrom] = useState(() => {
    const today = new Date();
    return isoDate(new Date(today.getFullYear(), today.getMonth(), 1));
  });
  const [to, setTo] = useState(() => isoDate(new Date()));
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");

  async function load() {
    setError("");
    try {
      setReport(await api<Report>("GET", `/api/admin/reports/totals?from=${from}&to=${to}`));
    } catch (failure) {
      setError(errorText(failure, "That did not work"));
    }
  }

  // The shifts of the month so far are listed on opening, so Reopen is in reach at once.
  useEffect(() => {
    void load();
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- runs once, when the tab opens
  }, []);

  async function change(url: string) {
    setError("");
    try {
      await api("POST", url);
      await load();
      props.onChanged();
    } catch (failure) {
      setError(errorText(failure, "That did not work"));
    }
  }

  const range = `from=${from}&to=${to}`;
  return (
    <section class="panel">
      <div class="panel-head">
        <h2>Shifts and reports</h2>
        <HelpPopout topic="reports" />
      </div>
      <div class="row end">
        <label>
          From
          <input type="date" value={from} onInput={(e) => setFrom(e.currentTarget.value)} />
        </label>
        <label>
          To
          <input type="date" value={to} onInput={(e) => setTo(e.currentTarget.value)} />
        </label>
        <button class="primary" onClick={load}>
          Show totals
        </button>
      </div>
      <ErrorMessage text={error} />
      {report && <ReportResults report={report} onChange={change} />}
      <CsvLinks range={range} />
    </section>
  );
}

// Downloads of the same range as CSV files for a spreadsheet.
function CsvLinks(props: { range: string }) {
  const shiftsCsv = `/api/admin/reports/shifts.csv?${props.range}`;
  const cardsCsv = `/api/admin/reports/cards.csv?${props.range}`;
  const recapCsv = `/api/admin/reports/daily-recap.csv?${props.range}`;
  const activityCsv = `/api/admin/reports/activity.csv?${props.range}`;
  return (
    <div class="choices">
      <a class="button" href={recapCsv} download>
        Download daily recap (CSV)
      </a>
      <a class="button" href={shiftsCsv} download>
        Download shift totals (CSV)
      </a>
      <a class="button" href={cardsCsv} download>
        Download cards (CSV)
      </a>
      <a class="button" href={activityCsv} download>
        Download activity (CSV)
      </a>
    </div>
  );
}

function useAccounts(setError: (message: string) => void) {
  const [accounts, setAccounts] = useState<AdminAccountListing[]>([]);

  async function load() {
    setAccounts(await api<AdminAccountListing[]>("GET", "/api/admin/accounts"));
  }

  useEffect(() => {
    load().catch((failure) => setError(errorText(failure, "That did not work")));
    const refresh = () =>
      load().catch((failure) => {
        if (!(failure instanceof ApiError) || failure.status !== 403) return;
        // Tabs share one sign-in, so this one is no longer an admin's and the list is out of date.
        setAccounts([]);
        setError(
          "Another account has signed in on this browser, so this tab is no longer signed in as " +
            "an admin. To use both at once, use two browsers or two devices.",
        );
      });
    const timer = setInterval(() => void refresh(), ACCOUNTS_REFRESH_MS);
    return () => clearInterval(timer);
  }, [setError]);

  return { accounts, load };
}

function Accounts(props: { identity: Identity; onChanged: () => void }) {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const { accounts, load } = useAccounts(setError);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role | "">("");

  async function addAccount(event: Event) {
    event.preventDefault();
    setError("");
    setMessage("");
    try {
      await api("POST", "/api/admin/accounts", { username, password, role });
      setUsername("");
      setPassword("");
      setRole("");
      await load();
      props.onChanged();
    } catch (failure) {
      setError(errorText(failure, "That did not work"));
    }
  }

  return (
    <section class="panel">
      <div class="panel-head">
        <h2>Accounts</h2>
        <HelpPopout topic="accounts" />
      </div>
      {message && <p class="success">{message}</p>}
      <ErrorMessage text={error} />
      <ul class="cards">
        {accounts.map((account) => (
          <AccountRow
            key={account.username}
            account={account}
            isSelf={account.username === props.identity.username}
            onError={setError}
            onPasswordChanged={() => {
              setError("");
              setMessage(`Password changed for ${account.username}`);
              props.onChanged();
            }}
            onChanged={async () => {
              setError("");
              await load();
              props.onChanged();
            }}
          />
        ))}
      </ul>
      <form class="stack" onSubmit={addAccount}>
        <div class="row">
          <label>
            Username
            <input
              required
              autocomplete="off"
              autocapitalize="off"
              value={username}
              onInput={(e) => setUsername(e.currentTarget.value)}
            />
          </label>
          <label>
            Password
            <input
              type="password"
              required
              minLength={10}
              autocomplete="new-password"
              value={password}
              onInput={(e) => setPassword(e.currentTarget.value)}
            />
          </label>
        </div>
        <fieldset>
          <legend>Role</legend>
          <div class="radios">
            {ROLE_OPTIONS.map((option) => (
              <label key={option.role}>
                <input
                  type="radio"
                  name="role"
                  required
                  checked={role === option.role}
                  onChange={() => setRole(option.role)}
                />
                {option.label}
              </label>
            ))}
          </div>
        </fieldset>
        <button type="submit">Add account</button>
      </form>
    </section>
  );
}

function AccountRow(props: {
  account: AdminAccountListing;
  isSelf: boolean;
  onError: (message: string) => void;
  onPasswordChanged: () => void;
  onChanged: () => Promise<void>;
}) {
  const { account, isSelf, onError, onPasswordChanged, onChanged } = props;
  const [changing, setChanging] = useState(false);
  const [password, setPassword] = useState("");

  async function savePassword(event: Event) {
    event.preventDefault();
    try {
      await api("PUT", `/api/admin/accounts/${encodeURIComponent(account.username)}/password`, {
        password,
      });
      setPassword("");
      setChanging(false);
      onPasswordChanged();
    } catch (failure) {
      onError(errorText(failure, "That did not work"));
    }
  }

  async function change(request: Promise<unknown>) {
    try {
      await request;
      await onChanged();
    } catch (failure) {
      onError(errorText(failure, "That did not work"));
    }
  }

  const url = `/api/admin/accounts/${encodeURIComponent(account.username)}`;

  return (
    <li class="account">
      <span class="who">
        <strong>{account.username}</strong> <span class="status">{roleLabel(account.role)}</span>
        {account.disabled && (
          <>
            {" "}
            <span class="status">Turned off</span>
          </>
        )}
        <span class={account.connected > 0 ? "connection" : "connection away"}>
          {connectedText(account.connected)}
        </span>
      </span>
      <span class="choices">
        <button aria-expanded={changing} onClick={() => setChanging(!changing)}>
          Change password<ScreenReaderText> for {account.username}</ScreenReaderText>
        </button>
        {/* One that never acted can go; the activity log still names one that did. */}
        {!isSelf && !account.used && (
          <ConfirmButton
            label={
              <>
                Remove<ScreenReaderText> {account.username}</ScreenReaderText>
              </>
            }
            question={`Remove the account ${account.username}?`}
            yes="Yes, remove"
            onYes={() => void change(api("DELETE", url))}
          />
        )}
        {!isSelf && account.used && !account.disabled && (
          <ConfirmButton
            label={
              <>
                Turn off<ScreenReaderText> {account.username}</ScreenReaderText>
              </>
            }
            question={`Turn off ${account.username}? Every device signed in to it is signed out.`}
            yes="Yes, turn off"
            onYes={() => void change(api("PUT", `${url}/disabled`, { disabled: true }))}
          />
        )}
        {account.disabled && (
          <button onClick={() => void change(api("PUT", `${url}/disabled`, { disabled: false }))}>
            Turn on<ScreenReaderText> {account.username}</ScreenReaderText>
          </button>
        )}
      </span>
      {changing && (
        <form class="row end full" onSubmit={savePassword}>
          <label>
            New password
            <input
              type="password"
              required
              minLength={10}
              autocomplete="new-password"
              value={password}
              onInput={(e) => setPassword(e.currentTarget.value)}
            />
          </label>
          <button type="submit">Save password</button>
        </form>
      )}
    </li>
  );
}

function Activity(props: { version: number }) {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    api<AuditEntry[]>("GET", "/api/admin/audit")
      .then(setEntries)
      .catch((failure) => setError(errorText(failure, "That did not work")));
  }, [props.version]);

  return (
    <section class="panel">
      <div class="panel-head">
        <h2>Recent activity</h2>
        <HelpPopout topic="activity" />
      </div>
      <ErrorMessage text={error} />
      <ul class="activity">
        {entries.map((entry) => (
          <li key={entry.id}>
            <time>{new Date(entry.at).toLocaleString()}</time> <strong>{entry.actor}</strong>{" "}
            {entry.action} <code>{entry.detail}</code>
          </li>
        ))}
      </ul>
    </section>
  );
}
