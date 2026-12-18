// A station sets up its outbox, live connection and timers once per sign-in. The callbacks
// they use read only state setters, refs and values fixed for that sign-in, so listing
// them as dependencies would only reconnect and resubscribe for no reason.
/* oxlint-disable react-hooks/exhaustive-deps */
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { WorkingRole } from "../../server/accounts.js";
import type { LiveMessage } from "../../server/card-routes.js";
import { Admin } from "./Admin.js";
import { ApiError, api, connectLive, errorText } from "./api.js";
import { afterRender, ConfirmButton, focusHeading, ScreenReaderText } from "./Controls.js";
import { Distribution } from "./Distribution.js";
import { FrontDesk } from "./FrontDesk.js";
import { Help } from "./Help.js";
import { Outbox } from "./outbox.js";
import type { QueuedWrite } from "./outbox.js";
import { withPending } from "./pending.js";
import type { ShiftView } from "./pending.js";
import {
  applyLiveMessage,
  classifyLoadFailure,
  dayInWords,
  isoDate,
  savedShift,
  settleShiftLoad,
  shiftOnScreen,
} from "./state.js";
import { Summary } from "./Summary.js";
import type {
  Card,
  Numbering,
  Shift,
  ShiftWithCards,
  StationIdentity,
  Submit,
  UpdateCard,
} from "./types.js";

type View = "front_desk" | "distribution" | "summary" | "admin" | "help";

const VIEW_LABELS: Record<View, string> = {
  front_desk: "Front desk",
  distribution: "Distribution",
  summary: "Totals",
  admin: "Admin",
  help: "Help",
};

const VIEWS_BY_ROLE: Record<WorkingRole, View[]> = {
  front_desk: ["front_desk", "summary", "help"],
  distribution: ["distribution", "summary", "help"],
  admin: ["front_desk", "distribution", "summary", "admin", "help"],
};

const STATION_NAMES: Record<WorkingRole, string> = {
  front_desk: "Front desk",
  distribution: "Distribution",
  admin: "Admin",
};

// The admin and help screens don't depend on today's shift.
const SHIFT_VIEWS: ReadonlySet<View> = new Set(["front_desk", "distribution", "summary"]);

const DATE_CHECK_INTERVAL_MS = 60 * 1000;

// A socket can stop delivering without closing, so stations also catch up on a timer.
const SYNC_INTERVAL_MS = 30 * 1000;

interface Rejection {
  id: string;
  label: string;
  message: string;
}

export function Station(props: { identity: StationIdentity; onSignedOut: () => void }) {
  const { identity } = props;
  const [shift, setShift] = useState<ShiftWithCards | null | undefined>(undefined);
  const [connected, setConnected] = useState(true);
  const [notice, setNotice] = useState("");
  const [rejections, setRejections] = useState<Rejection[]>([]);
  const [view, setView] = useState<View>(
    identity.role === "distribution" ? "distribution" : "front_desk",
  );
  // Dedicated devices stay signed in for weeks, so "today" must keep moving.
  const [today, setToday] = useState(() => isoDate(new Date()));
  // The intake operator's initials last used at this station, kept here so that a look at
  // another tab doesn't lose them, and tied to their shift so they never carry into the next.
  const [keptInitials, setKeptInitials] = useState({ shiftId: 0, initials: "" });
  // The cards this device created, so that a number the server gives one after a poor connection
  // can still be shown to whoever saved it. See ADR 0049.
  const [madeHere, setMadeHere] = useState<Numbering["madeHere"]>([]);
  const recordMade = useCallback((clientId: unknown, card: Card) => {
    if (typeof clientId !== "string") return;
    setMadeHere((current) => [...current.slice(-49), { clientId, card }]);
  }, []);

  // The warning goes away silently when the connection returns, so its return is said aloud.
  const [reconnected, setReconnected] = useState(false);
  const wasLost = useRef(false);
  useEffect(() => {
    if (!connected) {
      wasLost.current = true;
      setReconnected(false);
    } else if (wasLost.current) {
      wasLost.current = false;
      setReconnected(true);
    }
  }, [connected]);

  // Choosing a screen moves focus to its heading, so that a screen reader says where the
  // user now is. Nothing moves when the station first loads.
  const heading = useRef<HTMLHeadingElement>(null);
  const date = useRef(today);
  const snapshotKey = `shift:${identity.username}`;

  // The live connection's callbacks are set up once, so they read the shift through a ref.
  const latestShift = useRef(shift);
  latestShift.current = shift;

  // Every change to the shift goes through here, whether this station made it or heard it. While
  // a reload waits for its answer the changes are kept, because the answer may be older than
  // they are and would erase them. Each is numbered, and a reload replays those from after it began.
  const madeDuringReload = useRef<{ order: number; message: LiveMessage }[]>([]);
  const changeCount = useRef(0);
  const reloading = useRef(0);
  const change = useCallback((message: LiveMessage) => {
    if (reloading.current > 0) {
      madeDuringReload.current.push({ order: changeCount.current, message });
    }
    changeCount.current += 1;
    setShift((current) => applyLiveMessage(current, message));
  }, []);

  const applyCard = useCallback((card: Card) => {
    change({ type: "card", card });
  }, []);

  // Admins only, and it needs a connection: a deletion is never queued. See ADR 0019.
  const deleteCard =
    identity.role === "admin"
      ? async (card: Card) => {
          setNotice("");
          try {
            // The card stays, marked deleted, and the answer is that card. See ADR 0050.
            applyCard(await api<Card>("DELETE", `/api/cards/${card.id}`));
          } catch (failure) {
            setNotice(errorText(failure, "Could not delete that card"));
          }
        }
      : undefined;

  const outbox = useMemo(
    () =>
      new Outbox({
        storage: localStorage,
        key: `outbox:${identity.username}`,
        send: (write) => api(write.method, write.url, write.body),
        onSent: (write, data) => {
          if (write.kind === "card-create" || write.kind === "card-update") {
            applyCard(data as Card);
          }
          if (write.kind === "card-create") recordMade(write.body.clientId, data as Card);
        },
        onRejected: (write: QueuedWrite, error: ApiError) => {
          if (error.body.card) {
            applyCard(error.body.card as Card);
          }
          setRejections((current) => [
            ...current,
            { id: write.id, label: write.label, message: error.message },
          ]);
        },
        onSessionEnded: props.onSignedOut,
      }),
    [],
  );
  const [queued, setWaiting] = useState<QueuedWrite[]>(outbox.items);
  useEffect(() => outbox.subscribe(setWaiting), []);
  // A card whose typed number was taken is kept, but it is not waiting to send.
  const waiting = useMemo(() => queued.filter((write) => !write.taken), [queued]);
  const taken = useMemo(() => queued.filter((write) => write.taken), [queued]);

  const loadShift = useCallback(async () => {
    const requested = date.current;
    const began = changeCount.current;
    reloading.current += 1;
    try {
      const loaded = await api<ShiftWithCards>("GET", `/api/shifts?date=${requested}`);
      // An answer for a day that has since ended must not replace the new day's shift.
      if (requested !== date.current) return;
      const since = madeDuringReload.current.filter((entry) => entry.order >= began);
      setShift(
        settleShiftLoad(
          loaded,
          since.map((entry) => entry.message),
        ),
      );
      setConnected(true);
    } catch (failure) {
      if (requested !== date.current) return;
      switch (classifyLoadFailure(failure)) {
        case "no-shift":
          setShift(null);
          setConnected(true);
          break;
        case "sign-out":
          props.onSignedOut();
          break;
        case "offline":
          setConnected(false);
          setShift((current) => current ?? savedShift(localStorage, snapshotKey, date.current));
          break;
        case "notice":
          setNotice("Could not load the shift. Check the connection.");
      }
    } finally {
      reloading.current -= 1;
      if (reloading.current === 0) madeDuringReload.current = [];
    }
  }, []);

  // Sends what is waiting first, so that reloading shows the result.
  const sync = useCallback(async () => {
    await outbox.flush();
    await loadShift();
  }, []);

  useEffect(() => {
    if (shift) {
      localStorage.setItem(snapshotKey, JSON.stringify(shift));
    }
  }, [shift]);

  useEffect(() => {
    void sync();
    const timer = setInterval(() => void sync(), SYNC_INTERVAL_MS);
    const goneOffline = () => setConnected(false);
    const backOnline = () => void sync();
    window.addEventListener("offline", goneOffline);
    window.addEventListener("online", backOnline);
    return () => {
      clearInterval(timer);
      window.removeEventListener("offline", goneOffline);
      window.removeEventListener("online", backOnline);
    };
  }, []);

  useEffect(() => {
    return connectLive({
      onOpen: () => void sync(),
      onClose: () => {
        setConnected(false);
        // The socket also closes when the session ends, such as a changed password.
        api("GET", "/api/me").catch((failure) => {
          if (failure instanceof ApiError && failure.status === 401) {
            props.onSignedOut();
          }
        });
      },
      onMessage: (message) => {
        const live = message as LiveMessage;
        // An update can arrive before this station knows the shift was opened.
        if (!latestShift.current) void loadShift();
        change(live);
      },
    });
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      const current = isoDate(new Date());
      if (current !== date.current) {
        date.current = current;
        setToday(current);
        void loadShift();
      }
    }, DATE_CHECK_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);

  async function closeShift(shiftId: number) {
    setNotice("");
    try {
      const closed = await api<Shift>("POST", `/api/shifts/${shiftId}/close`);
      change({ type: "shift", shift: closed });
    } catch (failure) {
      setNotice(errorText(failure, "Could not close the shift"));
    }
  }

  async function reopenShift(shiftId: number) {
    setNotice("");
    try {
      const reopened = await api<Shift>("POST", `/api/admin/shifts/${shiftId}/reopen`);
      change({ type: "shift", shift: reopened });
    } catch (failure) {
      setNotice(errorText(failure, "Could not reopen the shift"));
    }
  }

  async function openShift() {
    setNotice("");
    try {
      const created = await api<Shift>("POST", "/api/shifts", { date: date.current });
      setShift({ ...created, cards: [], returnedBatches: [] });
    } catch (failure) {
      // Another station opened it first, which is fine.
      if (failure instanceof ApiError && failure.status === 409) {
        await loadShift();
      } else {
        setNotice(errorText(failure, "Could not open the shift"));
      }
    }
  }

  const updateCard: UpdateCard = async (card, changes) => {
    setNotice("");
    try {
      const result = await outbox.submit({
        kind: "card-update",
        method: "PATCH",
        url: `/api/cards/${card.id}`,
        cardId: card.id,
        body: { revision: card.revision, ...changes },
        label: `Card ${card.number}`,
      });
      if (result.status === "sent") {
        applyCard(result.data as Card);
      }
    } catch (failure) {
      if (failure instanceof ApiError && failure.body.card) {
        const current = failure.body.card as Card;
        applyCard(current);
        setNotice(
          current.status === "deleted"
            ? `Card ${card.number} was deleted, so it cannot be changed.`
            : `Card ${card.number} was changed at another station. Please review it.`,
        );
      } else {
        setNotice(errorText(failure, "Could not save that change"));
      }
    }
  };

  async function signOut() {
    setNotice("");
    try {
      await api("POST", "/api/logout");
      localStorage.removeItem(snapshotKey);
      props.onSignedOut();
    } catch (failure) {
      setNotice(errorText(failure, "Could not sign out"));
    }
  }

  const shiftView = useMemo(() => {
    const shown = shiftOnScreen(shift, today);
    return shown ? withPending(shown, queued) : shown;
  }, [shift, queued, today]);

  const numbering: Numbering = {
    connected,
    madeHere,
    onRetake: (id) => {
      outbox.retakeNumber(id);
      void sync();
    },
  };

  return (
    <div class="station">
      <header class="bar">
        <div class="station-id">
          <strong class="station-name">{STATION_NAMES[identity.role]}</strong>
          <span class="station-date">{dayInWords(today)}</span>
        </div>
        <span class={connected ? "connection online" : "connection offline"}>
          {connected ? "Connected" : "Offline"}
        </span>
        <nav class="tabs" aria-label="Screens">
          {VIEWS_BY_ROLE[identity.role].map((option) => (
            <button
              key={option}
              class={view === option ? "selected" : ""}
              aria-current={view === option ? "page" : undefined}
              onClick={() => {
                if (option === view) return;
                setView(option);
                afterRender(() => focusHeading(heading.current));
              }}
            >
              {VIEW_LABELS[option]}
            </button>
          ))}
        </nav>
        {/* Station devices stay signed in, so this is kept small and out of the way. */}
        <button class="signout" onClick={signOut}>
          Sign out
        </button>
      </header>

      <main>
        <h1 class="sr-only" ref={heading}>
          {VIEW_LABELS[view]}
        </h1>
        {/* Always present, so that screen readers read out what appears in them. */}
        <div class="live" aria-live="polite">
          {!connected && (
            <p class="warning">
              Connection lost. Entries are being kept on this device. This station can't see new
              entries from others until it returns.
            </p>
          )}
          {waiting.length > 0 && (
            <p class="warning">
              {waiting.length} {waiting.length === 1 ? "entry" : "entries"} waiting to send. Totals
              will update once they arrive.
            </p>
          )}
          {taken.length > 0 && (
            <p class="warning">
              {taken.length === 1 ? "A card was" : `${taken.length} cards were`} given a number
              another desk already used. Open the list of cards and choose Get a new number.
            </p>
          )}
          {reconnected && <ScreenReaderText>Connected again.</ScreenReaderText>}
        </div>
        <div class="live" role="alert">
          {notice && <p class="error">{notice}</p>}
          {rejections.map((rejection) => (
            <div class="rejected" key={rejection.id}>
              <span>
                <strong>{rejection.label}</strong> could not be saved: {rejection.message}
              </span>
              <button
                onClick={() =>
                  setRejections((current) => current.filter((other) => other.id !== rejection.id))
                }
              >
                Dismiss<ScreenReaderText> the message about {rejection.label}</ScreenReaderText>
              </button>
            </div>
          ))}
        </div>

        {view === "admin" && <Admin identity={identity} />}
        {view === "help" && <Help role={identity.role} />}

        {SHIFT_VIEWS.has(view) && (
          <ShiftScreen
            view={view}
            today={today}
            shift={shiftView}
            connected={connected}
            submit={async (write) => {
              const result = await outbox.submit(write);
              if (result.status === "sent" && write.kind === "card-create") {
                recordMade(write.body.clientId, result.data as Card);
              }
              return result;
            }}
            onSaved={applyCard}
            onUpdate={updateCard}
            onDelete={deleteCard}
            onOpenShift={openShift}
            onCloseShift={closeShift}
            onReopenShift={identity.role === "admin" ? reopenShift : undefined}
            keptInitials={keptInitials}
            onKeepInitials={setKeptInitials}
            numbering={numbering}
          />
        )}
      </main>
    </div>
  );
}

interface ShiftScreenProps {
  view: View;
  today: string;
  shift: ShiftView | null | undefined;
  connected: boolean;
  submit: Submit;
  onSaved: (card: Card) => void;
  onUpdate: UpdateCard;
  onDelete: ((card: Card) => void) | undefined;
  onOpenShift: () => void;
  onCloseShift: (shiftId: number) => void;
  // Only an admin can reopen a shift (ADR 0013).
  onReopenShift: ((shiftId: number) => void) | undefined;
  keptInitials: { shiftId: number; initials: string };
  onKeepInitials: (kept: { shiftId: number; initials: string }) => void;
  numbering: Numbering;
}

// What the tabs that depend on today's shift show: still loading, not opened yet, closed,
// or the tab itself.
function ShiftScreen(props: ShiftScreenProps) {
  const { view, shift } = props;
  if (shift === undefined) {
    return (
      <p class="notice">
        {props.connected
          ? "Loading…"
          : "Today's shift can't be loaded until the connection returns."}
      </p>
    );
  }
  if (shift === null) {
    return (
      <div class="panel">
        <p>No shift has been opened for today.</p>
        <button class="primary" onClick={props.onOpenShift}>
          Open today's shift
        </button>
      </div>
    );
  }
  if (shift.status === "closed") {
    const { onReopenShift } = props;
    return (
      <>
        <p class="warning">
          This shift is closed. An admin can reopen it if something needs correcting.
        </p>
        {onReopenShift && (
          <div class="panel">
            <ConfirmButton
              label="Reopen shift"
              question="Reopen this shift? It stays open until someone closes it by hand."
              yes="Yes, reopen the shift"
              onYes={() => onReopenShift(shift.id)}
            />
          </div>
        )}
        <Summary shift={shift} />
      </>
    );
  }
  // An earlier shift still open: its cards are finished first, and today's opens after it
  // closes. The front desk gets no form, so today's Families can't go into it. See ADR 0040.
  if (shift.date < props.today) {
    const banner = (
      <p class="stop shift-banner">
        {dayInWords(shift.date)}'s shift is still open. On Distribution, mark each card still
        waiting distributed or left without food, then close the shift. Today's shift can be opened
        after that.
      </p>
    );
    if (view === "front_desk") return banner;
    return (
      <>
        {banner}
        <ShiftTab {...props} shift={shift} />
      </>
    );
  }
  return <ShiftTab {...props} shift={shift} />;
}

// The tab itself, for an open shift.
function ShiftTab(props: ShiftScreenProps & { shift: ShiftView }) {
  const { view, shift } = props;
  if (view === "front_desk") {
    return (
      // Keyed by shift, so the initials kept between cards never carry into another shift.
      <FrontDesk
        key={shift.id}
        shift={shift}
        submit={props.submit}
        onSaved={props.onSaved}
        onUpdate={props.onUpdate}
        onDelete={props.onDelete}
        keptInitials={props.keptInitials.shiftId === shift.id ? props.keptInitials.initials : ""}
        onKeepInitials={(initials) => props.onKeepInitials({ shiftId: shift.id, initials })}
        numbering={props.numbering}
      />
    );
  }
  if (view === "distribution") {
    return (
      <Distribution
        shift={shift}
        submit={props.submit}
        onSaved={props.onSaved}
        onUpdate={props.onUpdate}
        onDelete={props.onDelete}
        onCloseShift={() => props.onCloseShift(shift.id)}
        numbering={props.numbering}
      />
    );
  }
  return <Summary shift={shift} />;
}
