// The shift is set up once per sign-in, and its callbacks read only state setters and refs, so
// listing them as dependencies would only replace them for no reason.
/* oxlint-disable react-hooks/exhaustive-deps */
import { useCallback, useRef, useState } from "preact/hooks";
import type { LiveMessage } from "../../server/card-routes.js";
import { applyLiveMessage, settleShiftLoad } from "./state.js";
import type { Card, ShiftWithCards } from "./types.js";

// The shift as this station knows it, and every change made to it here or heard from others.
export function useShiftState() {
  const [shift, setShift] = useState<ShiftWithCards | null | undefined>(undefined);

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

  // Begins a reload. Its answer goes to `settle`, which replays the changes made since it began,
  // and `finish` is called once it is over, whatever the answer.
  const startReload = useCallback(() => {
    const began = changeCount.current;
    reloading.current += 1;
    return {
      settle(loaded: ShiftWithCards) {
        const since = madeDuringReload.current.filter((entry) => entry.order >= began);
        setShift(
          settleShiftLoad(
            loaded,
            since.map((entry) => entry.message),
          ),
        );
      },
      finish() {
        reloading.current -= 1;
        if (reloading.current === 0) madeDuringReload.current = [];
      },
    };
  }, []);

  return { shift, setShift, latestShift, change, applyCard, startReload };
}

export type ShiftState = ReturnType<typeof useShiftState>;
