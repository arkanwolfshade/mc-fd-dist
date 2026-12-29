import { useMemo, useRef, useState } from "preact/hooks";
import { Admin } from "./Admin.js";
import { ApiError, api, errorText } from "./api.js";
import { afterRender, ConfirmButton, focusHeading } from "./Controls.js";
import { Distribution } from "./Distribution.js";
import { FrontDesk } from "./FrontDesk.js";
import { Help } from "./Help.js";
import { withPending } from "./pending.js";
import type { ShiftView } from "./pending.js";
import { dayInWords, shiftOnScreen } from "./state.js";
import { StationHeader, StationNotices, VIEW_LABELS } from "./StationChrome.js";
import type { View } from "./StationChrome.js";
import { Summary } from "./Summary.js";
import type { Card, Numbering, Shift, StationIdentity, Submit, UpdateCard } from "./types.js";
import { useOutbox } from "./useOutbox.js";
import { snapshotKey, useShiftSync } from "./useShiftSync.js";
import { useShiftState } from "./useShiftState.js";

// The admin and help screens don't depend on today's shift.
const SHIFT_VIEWS: ReadonlySet<View> = new Set(["front_desk", "distribution", "summary"]);

// Why a change to a card was refused, given the card as the server has it.
function outdatedText(number: number, current: Card): string {
  return current.status === "deleted"
    ? `Card ${number} was deleted, so it cannot be changed.`
    : `Card ${number} was changed at another station. Please review it.`;
}

export function Station(props: { identity: StationIdentity; onSignedOut: () => void }) {
  const { identity } = props;
  const [notice, setNotice] = useState("");
  const [view, setView] = useState<View>(
    identity.role === "distribution" ? "distribution" : "front_desk",
  );
  // The intake operator's initials last used at this station, kept here so that a look at
  // another tab doesn't lose them, and tied to their shift so they never carry into the next.
  const [keptInitials, setKeptInitials] = useState({ shiftId: 0, initials: "" });

  // Choosing a screen moves focus to its heading, so that a screen reader says where the
  // user now is. Nothing moves when the station first loads.
  const heading = useRef<HTMLHeadingElement>(null);

  // In this order: the outbox applies cards to the shift, and syncing sends the outbox first.
  const shiftState = useShiftState();
  const { shift, setShift, change, applyCard } = shiftState;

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

  const { outbox, queued, waiting, taken, rejections, dismiss, madeHere, submit } = useOutbox({
    username: identity.username,
    applyCard,
    onSignedOut: props.onSignedOut,
  });

  const { connected, reconnected, today, date, loadShift, sync } = useShiftSync({
    username: identity.username,
    outbox,
    shiftState,
    onSignedOut: props.onSignedOut,
    setNotice,
  });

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
      return null;
    } catch (failure) {
      let refusal = errorText(failure, "Could not save that change");
      if (failure instanceof ApiError && failure.body.card) {
        const current = failure.body.card as Card;
        applyCard(current);
        refusal = outdatedText(card.number, current);
      }
      setNotice(refusal);
      return refusal;
    }
  };

  async function signOut() {
    setNotice("");
    try {
      await api("POST", "/api/logout");
      localStorage.removeItem(snapshotKey(identity.username));
      props.onSignedOut();
    } catch (failure) {
      setNotice(errorText(failure, "Could not sign out"));
    }
  }

  const shiftView = useMemo(() => {
    const shown = shiftOnScreen(shift, today);
    return shown ? withPending(shown, queued) : shown;
  }, [shift, queued, today]);

  function chooseView(option: View) {
    if (option === view) return;
    setView(option);
    afterRender(() => focusHeading(heading.current));
  }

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
      <StationHeader
        role={identity.role}
        today={today}
        connected={connected}
        view={view}
        onChooseView={chooseView}
        onSignOut={signOut}
      />

      <main>
        <h1 class="sr-only" ref={heading}>
          {VIEW_LABELS[view]}
        </h1>
        <StationNotices
          connected={connected}
          waiting={waiting.length}
          taken={taken.length}
          reconnected={reconnected}
          notice={notice}
          rejections={rejections}
          onDismiss={dismiss}
        />

        {view === "admin" && <Admin identity={identity} />}
        {view === "help" && <Help role={identity.role} />}

        {SHIFT_VIEWS.has(view) && (
          <ShiftScreen
            view={view}
            today={today}
            shift={shiftView}
            connected={connected}
            submit={submit}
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
        dayIsOver={shift.date < props.today}
      />
    );
  }
  return <Summary shift={shift} />;
}
