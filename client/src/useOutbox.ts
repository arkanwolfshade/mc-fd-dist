// The outbox is set up once per sign-in. Its callbacks read only state setters and values fixed
// for that sign-in, so listing them as dependencies would only rebuild it for no reason.
/* oxlint-disable react-hooks/exhaustive-deps */
import { useCallback, useEffect, useMemo, useState } from "preact/hooks";
import { api } from "./api.js";
import type { ApiError } from "./api.js";
import { Outbox } from "./outbox.js";
import type { QueuedWrite } from "./outbox.js";
import type { Card, Numbering, Submit } from "./types.js";

export interface Rejection {
  id: string;
  label: string;
  message: string;
}

// A write may be sent again when its reply was lost. The server knows a repeated new record by its
// clientId, and a repeated change to a card by this id. See ADR 0014.
function sendWrite({ id, kind, method, url, body }: QueuedWrite): Promise<unknown> {
  return api(method, url, kind === "card-update" ? { ...body, writeId: id } : body);
}

// The browser reports only what another window stores, never this one's own changes.
function tidyAfterOtherWindows(outbox: Outbox): () => void {
  const onStorage = () => outbox.dropFinished();
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}

// The station's writes: sent at once when possible, otherwise kept on the device and sent in
// order once the connection returns. See ADR 0014.
export function useOutbox(options: {
  username: string;
  applyCard: (card: Card) => void;
  onSignedOut: () => void;
}) {
  const { username, applyCard, onSignedOut } = options;
  const [rejections, setRejections] = useState<Rejection[]>([]);

  // The cards this device created, so that a number the server gives one after a poor connection
  // can still be shown to whoever saved it. See ADR 0049.
  const [madeHere, setMadeHere] = useState<Numbering["madeHere"]>([]);
  const recordMade = useCallback((clientId: unknown, card: Card) => {
    if (typeof clientId !== "string") return;
    setMadeHere((current) => [...current.slice(-49), { clientId, card }]);
  }, []);

  const outbox = useMemo(
    () =>
      new Outbox({
        storage: localStorage,
        key: `outbox:${username}`,
        send: sendWrite,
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
        onSessionEnded: onSignedOut,
      }),
    [],
  );
  const [queued, setWaiting] = useState<QueuedWrite[]>(outbox.items);
  useEffect(() => outbox.subscribe(setWaiting), []);
  useEffect(() => tidyAfterOtherWindows(outbox), []);
  // A card whose typed number was taken is kept, but it is not waiting to send.
  const waiting = useMemo(() => queued.filter((write) => !write.taken), [queued]);
  const taken = useMemo(() => queued.filter((write) => write.taken), [queued]);

  // A card saved at once is recorded as made here, so its number can be shown to whoever saved it.
  const submit: Submit = async (write) => {
    const result = await outbox.submit(write);
    if (result.status === "sent" && write.kind === "card-create") {
      recordMade(write.body.clientId, result.data as Card);
    }
    return result;
  };

  function dismiss(id: string) {
    setRejections((current) => current.filter((other) => other.id !== id));
  }

  return { outbox, queued, waiting, taken, rejections, dismiss, madeHere, submit };
}
