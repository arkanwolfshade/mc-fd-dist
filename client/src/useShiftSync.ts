// A station sets up its live connection and timers once per sign-in. The callbacks they use read
// only state setters, refs and values fixed for that sign-in, so listing them as dependencies
// would only reconnect and resubscribe for no reason.
/* oxlint-disable react-hooks/exhaustive-deps */
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { LiveMessage } from "../../server/card-routes.js";
import { ApiError, api, connectLive } from "./api.js";
import type { Outbox } from "./outbox.js";
import { classifyLoadFailure, isoDate, savedShift } from "./state.js";
import type { ShiftWithCards } from "./types.js";
import type { ShiftState } from "./useShiftState.js";

const DATE_CHECK_INTERVAL_MS = 60 * 1000;

// A socket can stop delivering without closing, so stations also catch up on a timer.
const SYNC_INTERVAL_MS = 30 * 1000;

// Most drops last a second or two. A warning for those hides nothing worth knowing, and makes the
// form ask for a card number and then stop asking while a volunteer is filling it in.
const LOST_GRACE_MS = 5 * 1000;

// Whether to say the station is connected: its return at once, its loss only once it has lasted.
function useConnected(): [boolean, (now: boolean) => void] {
  const [connected, setConnected] = useState(true);
  const losing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const report = useCallback((now: boolean) => {
    if (now) {
      clearTimeout(losing.current);
      losing.current = undefined;
      setConnected(true);
    } else {
      // Counted from the first sign of trouble, so repeated failures can't put the warning off.
      losing.current ??= setTimeout(() => setConnected(false), LOST_GRACE_MS);
    }
  }, []);
  useEffect(() => () => clearTimeout(losing.current), []);
  return [connected, report];
}

// Where a station keeps its last copy of the shift, for when it starts without a connection.
export function snapshotKey(username: string): string {
  return `shift:${username}`;
}

// Keeps the station's shift up to date: loading it, catching up on a timer and when the
// connection returns, hearing other stations live, and moving to the next day at midnight.
export function useShiftSync(options: {
  username: string;
  outbox: Outbox;
  shiftState: ShiftState;
  onSignedOut: () => void;
  setNotice: (notice: string) => void;
}) {
  const { outbox, onSignedOut, setNotice } = options;
  const { shift, setShift, latestShift, change, startReload } = options.shiftState;
  const key = snapshotKey(options.username);
  const [connected, setConnected] = useConnected();
  // Dedicated devices stay signed in for weeks, so "today" must keep moving.
  const [today, setToday] = useState(() => isoDate(new Date()));
  const date = useRef(today);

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

  const loadShift = useCallback(async () => {
    const requested = date.current;
    const reload = startReload();
    try {
      const loaded = await api<ShiftWithCards>("GET", `/api/shifts?date=${requested}`);
      // An answer for a day that has since ended must not replace the new day's shift.
      if (requested !== date.current) return;
      reload.settle(loaded);
      setConnected(true);
    } catch (failure) {
      if (requested !== date.current) return;
      switch (classifyLoadFailure(failure)) {
        case "no-shift":
          setShift(null);
          setConnected(true);
          break;
        case "sign-out":
          onSignedOut();
          break;
        case "offline":
          setConnected(false);
          setShift((current) => current ?? savedShift(localStorage, key, date.current));
          break;
        case "notice":
          setNotice("Could not load the shift. Check the connection.");
      }
    } finally {
      reload.finish();
    }
  }, []);

  // Sends what is waiting first, so that reloading shows the result.
  const sync = useCallback(async () => {
    await outbox.flush();
    await loadShift();
  }, []);

  useEffect(() => {
    if (shift) {
      localStorage.setItem(key, JSON.stringify(shift));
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
            onSignedOut();
          }
        });
      },
      onMessage: (message) => {
        const live = message as LiveMessage;
        // An update can arrive before this station knows the shift was opened. And when any shift
        // opens or closes, the server decides which one to show: an earlier one may be reopened.
        if (!latestShift.current || live.type === "shift") void loadShift();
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

  return { connected, reconnected, today, date, loadShift, sync };
}
