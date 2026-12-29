/* oxlint-disable react-hooks/exhaustive-deps -- the connection and timers are set up once, and read what changes through refs, as in Station.tsx */
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { DisplayCard, DisplayMessage } from "../../server/display.js";
import { cartCount } from "../../server/rules.js";
import { loadServerBuild } from "./About.js";
import { StateLabel } from "./CardActions.js";
import { ConfirmButton } from "./Controls.js";
import { SCREEN_COMMIT, wallVersion, type ServerBuild } from "./version.js";
import { api, ApiError, connectLive } from "./api.js";
import {
  applyDisplayMessage,
  isStale,
  queueView,
  rowsThatFit,
  screenFor,
  settleLoad,
  wallNote,
} from "./display-state.js";
import type { DisplayShift, KnownDisplayShift, QueueGroup } from "./display-state.js";
import { classifyLoadFailure, dayInWords, isoDate } from "./state.js";

const SYNC_INTERVAL_MS = 30 * 1000;
const SIGN_OUT_QUESTION_MS = 10 * 1000;
// Each row is this share of the screen's height, which styles.css also uses (.wall-row), so a row
// is the same size on any display and the room for rows is the same number of them.
const ROW_VH = 11;

function peopleAndCarts(card: DisplayCard): string {
  const people = card.familySize === 1 ? "1 person" : `${card.familySize} people`;
  const carts = cartCount(card);
  return `${people} · ${carts} ${carts === 1 ? "cart" : "carts"}`;
}

function clockTime(time: number): string {
  return new Date(time).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

// The partner and the front desk's note on one line. What does not fit is read on the distribution device.
function Note(props: { text: string }) {
  const line = useRef<HTMLSpanElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);

  useEffect(() => {
    // Held here, because the refs are emptied before the observer is disconnected.
    const box = line.current!;
    const words = text.current!;
    const measure = () => setCut(words.scrollWidth > box.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [props.text]);

  return (
    <span class="wall-note" ref={line}>
      <span class="wall-note-text" ref={text}>
        {props.text}
      </span>
      {cut && <span class="wall-see">See device</span>}
    </span>
  );
}

// What to put in the carts, the TEFAP bags first.
function Badges(props: { card: DisplayCard }) {
  const { tefapBags, seniorBox, cheese } = props.card;
  return (
    <span class="wall-badges">
      <span class="wall-badge">
        {tefapBags} TEFAP {tefapBags === 1 ? "bag" : "bags"}
      </span>
      {seniorBox && <span class="wall-badge">Senior Box</span>}
      {cheese && <span class="wall-badge">Cheese</span>}
    </span>
  );
}

function Row(props: { card: DisplayCard }) {
  const { card } = props;
  const note = wallNote(card);
  return (
    <li class={note ? "wall-row noted" : "wall-row"}>
      <span class="ticket wall-number">{card.number}</span>
      <span class="wall-details">
        <span class="wall-facts">{peopleAndCarts(card)}</span>
        <Badges card={card} />
        {note && <Note text={note} />}
      </span>
    </li>
  );
}

function Group(props: {
  state: "confirmed" | "called";
  title: string;
  hint: string;
  group: QueueGroup;
}) {
  const { state, title, hint, group } = props;
  return (
    <section class="wall-group">
      <h2>
        <StateLabel state={state} class="wall-state">
          {title} ({group.total})
        </StateLabel>
        <span class="wall-hint">{hint}</span>
      </h2>
      <ul class="wall-list">
        {group.total === 0 && <li class="wall-none">None</li>}
        {group.shown.map((card) => (
          <Row key={card.id} card={card} />
        ))}
        {group.hidden > 0 && <li class="wall-more">+{group.hidden} more waiting</li>}
      </ul>
    </section>
  );
}

// Signs the display out, once someone confirms it.
function SignOut(props: { lastHeard: number; onSignedOut: () => void }) {
  const [error, setError] = useState("");
  // Nobody stands at the wall to dismiss the message, so the next good reload does.
  useEffect(() => setError(""), [props.lastHeard]);

  async function signOut() {
    setError("");
    try {
      await api("POST", "/api/logout");
      props.onSignedOut();
    } catch {
      setError("Could not sign out. Try again.");
    }
  }

  return (
    <>
      <ConfirmButton
        label="Sign out"
        question="Sign this display out?"
        yes="Yes, sign out"
        onYes={() => void signOut()}
        expiresMs={SIGN_OUT_QUESTION_MS}
      />
      <span role="status">{error}</span>
    </>
  );
}

// Below the queue: sign out on the left, the version on the right. An admin's wall closes
// instead, because signing out there would sign the admin's other tabs out too.
function Corners(props: {
  server: ServerBuild | null;
  lastHeard: number;
  onSignedOut: () => void;
  onClose?: () => void;
}) {
  return (
    <>
      <div class="wall-signout">
        {props.onClose ? (
          <button onClick={props.onClose}>Close</button>
        ) : (
          <SignOut lastHeard={props.lastHeard} onSignedOut={props.onSignedOut} />
        )}
      </div>
      <p class="wall-version">{wallVersion(SCREEN_COMMIT, props.server)}</p>
    </>
  );
}

// The queue on the wall of the distribution room. It only reads, and is signed in once and left,
// so its one control is a small sign out in a corner. An admin can open it too, in a tab of its own.
// See ADR 0033 and 0034.
export function Display(props: { onSignedOut: () => void; onClose?: () => void }) {
  const [shift, setShift] = useState<KnownDisplayShift>(undefined);
  const [today, setToday] = useState(() => isoDate(new Date()));
  // Since when the connection has been down, and when the queue last came from the server.
  const [lostSince, setLostSince] = useState<number | null>(null);
  const [lastHeard, setLastHeard] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [capacity, setCapacity] = useState(1);
  const [server, setServer] = useState<ServerBuild | null>(null);

  const date = useRef(today);
  const latestShift = useRef(shift);
  latestShift.current = shift;
  const groups = useRef<HTMLDivElement>(null);
  // What the wall hears while a reload is waiting for its answer, so that the answer cannot
  // erase it. Each message is numbered, and a reload replays those from after it began.
  const heard = useRef<{ order: number; message: DisplayMessage }[]>([]);
  const heardCount = useRef(0);
  const reloading = useRef(0);

  const markConnected = useCallback((connected: boolean) => {
    if (connected) {
      setLostSince(null);
      setLastHeard(Date.now());
    } else {
      setLostSince((since) => since ?? Date.now());
    }
  }, []);

  const loadShift = useCallback(async () => {
    const requested = date.current;
    const began = heardCount.current;
    reloading.current += 1;
    try {
      const loaded = await api<DisplayShift>("GET", `/api/display?date=${requested}`);
      // An answer for a day that has since ended must not replace the new day's shift.
      if (requested !== date.current) return;
      const since = heard.current.filter((entry) => entry.order >= began);
      setShift(
        settleLoad(
          loaded,
          since.map((entry) => entry.message),
          requested,
        ),
      );
      markConnected(true);
    } catch (failure) {
      if (requested !== date.current) return;
      const outcome = classifyLoadFailure(failure);
      if (outcome === "no-shift") {
        setShift(null);
        markConnected(true);
      } else if (outcome === "sign-out") {
        props.onSignedOut();
      } else {
        markConnected(false);
      }
    } finally {
      reloading.current -= 1;
      if (reloading.current === 0) heard.current = [];
    }
  }, []);

  useEffect(() => {
    void loadShift();
    const timer = setInterval(() => void loadShift(), SYNC_INTERVAL_MS);
    const goneOffline = () => markConnected(false);
    const backOnline = () => void loadShift();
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
      path: "/api/live?view=wall",
      onOpen: () => {
        void loadShift();
        // Asked on every reconnection, which is what follows a deploy.
        void loadServerBuild().then((build) => build && setServer(build));
      },
      onClose: () => {
        markConnected(false);
        // The socket also closes when the session ends, such as a changed password.
        api("GET", "/api/me").catch((failure) => {
          if (failure instanceof ApiError && failure.status === 401) props.onSignedOut();
        });
      },
      onMessage: (message) => {
        // An update can arrive before the wall knows the shift was opened.
        if (!latestShift.current) void loadShift();
        const update = message as DisplayMessage;
        if (reloading.current > 0) {
          heard.current.push({ order: heardCount.current, message: update });
        }
        heardCount.current += 1;
        setShift((current) => applyDisplayMessage(current, update, date.current));
      },
    });
  }, []);

  // Each second, so that a connection that stays down is noticed, and so that "today" keeps
  // moving on a screen that stays signed in for weeks.
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
      const current = isoDate(new Date());
      if (current !== date.current) {
        date.current = current;
        setToday(current);
        void loadShift();
      }
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const stale = isStale({ lostSince, lastHeard, now });
  const screen = screenFor(shift, stale);
  const showingQueue = screen === "queue";

  // How many rows fit in a list, from the room it has, so a long queue ends in a count.
  useEffect(() => {
    const container = groups.current;
    if (!container) return undefined;
    const measure = () => {
      const space = container.querySelector(".wall-list")?.clientHeight ?? 0;
      setCapacity(rowsThatFit(space, (window.innerHeight * ROW_VH) / 100));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [showingQueue]);

  const view = queueView(shift ? shift.cards : [], capacity);

  return (
    <main class="wall">
      <header class="wall-bar">
        <h1>Distribution queue</h1>
        <span class="wall-date">{dayInWords(today)}</span>
      </header>
      <Corners server={server} lastHeard={lastHeard} {...props} />
      {screen === "queue" && (
        <div class="wall-groups" ref={groups}>
          <Group state="confirmed" title="Confirmed" hint="Being packed" group={view.confirmed} />
          <Group state="called" title="Called back" hint="Not yet confirmed" group={view.called} />
        </div>
      )}
      {screen === "offline" && (
        <div class="wall-notice offline" role="alert">
          <p class="wall-notice-title">Not connected</p>
          <p>The queue is hidden until the connection returns. Check the devices.</p>
          <p>Last updated {clockTime(lastHeard)}</p>
        </div>
      )}
      {screen === "loading" && <p class="wall-notice">Loading…</p>}
      {screen === "no-shift" && <p class="wall-notice">No shift is open today</p>}
      {screen === "closed" && <p class="wall-notice">Today's shift is closed</p>}
      {screen === "empty" && <p class="wall-notice">No families are waiting</p>}
    </main>
  );
}
