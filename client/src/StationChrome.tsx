import type { WorkingRole } from "../../server/accounts.js";
import { ScreenReaderText } from "./Controls.js";
import { dayInWords } from "./state.js";
import { useNewVersion } from "./useNewVersion.js";
import type { Rejection } from "./useOutbox.js";

export type View = "front_desk" | "distribution" | "summary" | "admin" | "help";

export const VIEW_LABELS: Record<View, string> = {
  front_desk: "Front desk",
  distribution: "Distribution",
  summary: "Totals",
  admin: "Admin",
  help: "Help",
};

// The address of the wall display's screen, for an admin. It fills a screen and has no tabs, so it
// opens in a browser tab of its own. See ADR 0034.
export const WALL_SEARCH = "?view=wall";

const TABS_BY_ROLE: Record<WorkingRole, (View | "wall")[]> = {
  front_desk: ["front_desk", "summary", "help"],
  distribution: ["distribution", "summary", "help"],
  admin: ["front_desk", "distribution", "wall", "summary", "admin", "help"],
};

const STATION_NAMES: Record<WorkingRole, string> = {
  front_desk: "Front desk",
  distribution: "Distribution",
  admin: "Admin",
};

// The bar across the top: which station, which day, the connection, the screens and sign out.
export function StationHeader(props: {
  role: WorkingRole;
  today: string;
  connected: boolean;
  view: View;
  onChooseView: (view: View) => void;
  onSignOut: () => void;
}) {
  const { role, view, connected } = props;
  return (
    <header class="bar">
      <div class="station-id">
        <strong class="station-name">{STATION_NAMES[role]}</strong>
        <span class="station-date">{dayInWords(props.today)}</span>
      </div>
      <span class={connected ? "connection online" : "connection offline"}>
        {connected ? "Connected" : "Offline"}
      </span>
      <nav class="tabs" aria-label="Screens">
        {TABS_BY_ROLE[role].map((option) =>
          option === "wall" ? (
            <button key={option} onClick={() => window.open(`/${WALL_SEARCH}`, "wall")}>
              Wall<ScreenReaderText> (opens in a new tab)</ScreenReaderText>
            </button>
          ) : (
            <button
              key={option}
              class={view === option ? "selected" : ""}
              aria-current={view === option ? "page" : undefined}
              onClick={() => props.onChooseView(option)}
            >
              {VIEW_LABELS[option]}
            </button>
          ),
        )}
      </nav>
      {/* Station devices stay signed in, so this is kept small and out of the way. */}
      <button class="signout" onClick={props.onSignOut}>
        Sign out
      </button>
    </header>
  );
}

// Shown until the page reloads itself, which it does once nobody is using it.
function OutdatedNotice(props: { unread: boolean }) {
  const { outdated } = useNewVersion(props.unread);
  return outdated ? (
    <div class="warning moved">
      <p>This screen is out of date. Finish what you are typing, then tap Reload.</p>
      <button onClick={() => location.reload()}>Reload</button>
    </div>
  ) : null;
}

// What the station says about its connection, its waiting entries and anything that failed.
export function StationNotices(props: {
  connected: boolean;
  waiting: number;
  taken: number;
  reconnected: boolean;
  notice: string;
  rejections: Rejection[];
  onDismiss: (id: string) => void;
}) {
  const { connected, waiting, taken } = props;
  return (
    <>
      {/* Always present, so that screen readers read out what appears in them. */}
      <div class="live" aria-live="polite">
        {!connected && (
          <p class="warning">
            Connection lost. Entries are being kept on this device. This station can't see new
            entries from others until it returns.
          </p>
        )}
        {waiting > 0 && (
          <p class="warning">
            {waiting} {waiting === 1 ? "entry" : "entries"} waiting to send. Totals will update once
            they arrive.
          </p>
        )}
        {taken > 0 && (
          <p class="warning">
            {taken === 1 ? "A card was" : `${taken} cards were`} given a number another desk already
            used. Open the list of cards and choose Get a new number.
          </p>
        )}
        <OutdatedNotice unread={props.rejections.length > 0} />
        {props.reconnected && <ScreenReaderText>Connected again.</ScreenReaderText>}
      </div>
      <div class="live" role="alert">
        {props.notice && <p class="error">{props.notice}</p>}
        {props.rejections.map((rejection) => (
          <div class="rejected" key={rejection.id}>
            <span>
              <strong>{rejection.label}</strong> could not be saved: {rejection.message}
            </span>
            <button onClick={() => props.onDismiss(rejection.id)}>
              Dismiss<ScreenReaderText> the message about {rejection.label}</ScreenReaderText>
            </button>
          </div>
        ))}
      </div>
    </>
  );
}
