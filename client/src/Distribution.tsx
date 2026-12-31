import { useEffect, useRef, useState } from "preact/hooks";
import {
  cartsShown,
  getsExtras,
  inDistributionQueue,
  waitingCardsRule,
} from "../../server/rules.js";
import { CartFields, PartnerCards, ReturnedBatches } from "./Batches.js";
import {
  CardNote,
  CorrectDetails,
  DeleteCardButton,
  Family,
  familyLabel,
  InfoFrom,
  LeftWithoutFoodButton,
  StatusLabel,
  Ticket,
} from "./CardActions.js";
import { afterRender, ScreenReaderText } from "./Controls.js";
import { HelpPopout } from "./HelpPopout.js";
import type { ShiftView } from "./pending.js";
import {
  distributionLists,
  hasWeight,
  loadsForCarts,
  checkBeforeDistribution,
  movedText,
  parseLoads,
} from "./state.js";
import type { Corrections } from "./state.js";
import type { Card, Numbering, Submit, UpdateCard } from "./types.js";

function distributedDetails(card: Card): string {
  return hasWeight(card.loads) ? `${card.totalWeight} lb` : "no weight";
}

interface Correcting {
  open: boolean;
  elsewhere: boolean;
  onOpen: (open: boolean) => void;
}

// Which cards are being corrected, and in which list each form is open.
function useCorrections() {
  const [corrections, setCorrections] = useState<Corrections>(new Map());
  function correctionIn(place: "queue" | "done", card: Card): Correcting {
    const openIn = corrections.get(card.id);
    return {
      open: openIn === place,
      elsewhere: openIn !== undefined && openIn !== place,
      onOpen: (open) =>
        setCorrections((current) => {
          const next = new Map(current);
          if (open) next.set(card.id, place);
          else next.delete(card.id);
          return next;
        }),
    };
  }
  return { corrections, correctionIn };
}

export function Distribution(props: {
  shift: ShiftView;
  submit: Submit;
  onSaved: (card: Card) => void;
  onUpdate: UpdateCard;
  // Given only to admins.
  onDelete: ((card: Card) => void) | undefined;
  onCloseShift: () => void;
  numbering: Numbering;
  // The shift is of an earlier day, so the front desk can't call its cards back. See ADR 0040.
  dayIsOver: boolean;
}) {
  const { shift, submit, onSaved, onUpdate, onDelete, onCloseShift, numbering, dayIsOver } = props;
  const [confirmClose, setConfirmClose] = useState(false);
  // Asking moves focus to "Keep it open", the safe answer; keeping it open puts it back.
  const closeButton = useRef<HTMLButtonElement>(null);
  const keepOpen = useRef<HTMLButtonElement>(null);
  function askToClose(asking: boolean) {
    setConfirmClose(asking);
    afterRender(() => (asking ? keepOpen : closeButton).current?.focus());
  }
  const { cards } = shift;
  const { corrections, correctionIn } = useCorrections();
  const lists = distributionLists(cards, corrections);
  const { queue, done, left, deleted, unserved } = lists;

  return (
    // The queue is the work of the whole shift, so on a wide screen it gets the wide column and
    // the rest share the narrow one. Stacked, the queue still comes first.
    <div class="columns queue-first">
      <section class="panel">
        <div class="panel-head">
          <h2>Queue ({queue.length})</h2>
          <HelpPopout topic="serving" />
        </div>
        {lists.shownQueue.length === 0 && <p class="notice">No families are waiting.</p>}
        <ul class="cards">
          {lists.shownQueue.map((card) => (
            <QueueCard
              key={card.id}
              card={card}
              onUpdate={onUpdate}
              correcting={correctionIn("queue", card)}
            />
          ))}
        </ul>
      </section>

      <div class="side-panels">
        <section class="panel">
          <h2>Distributed ({done.length})</h2>
          {lists.shownDone.length + left.length + deleted.length === 0 && (
            <p class="notice">Families marked distributed or left without food are listed here.</p>
          )}
          <ul class="cards">
            {[...lists.shownDone].reverse().map((card) => (
              <DistributedRow
                key={card.id}
                card={card}
                onUpdate={onUpdate}
                correcting={correctionIn("done", card)}
              />
            ))}
            {left.map((card) => (
              <LeftRow key={card.id} card={card} onUpdate={onUpdate} />
            ))}
            {/* Kept for the record, struck out, with nothing to press. See ADR 0050. */}
            {deleted.map((card) => (
              <li class="card-row deleted" key={card.id}>
                <Ticket number={card.number} />
                <Family card={card} />
                <StatusLabel status={card.status} />
              </li>
            ))}
          </ul>
        </section>

        <ReturnedBatches shift={shift} submit={submit} />
        <PartnerCards
          shift={shift}
          submit={submit}
          onSaved={onSaved}
          onDelete={onDelete}
          numbering={numbering}
        />

        <section class="panel">
          <div class="panel-head">
            <h2>Finish</h2>
            <HelpPopout topic="closing" />
          </div>
          {/* With cards still waiting the shift can't close, so the question becomes a stop that
            lists them (ADR 0040). Red stops; yellow asks. */}
          {confirmClose ? (
            <div class={unserved.length > 0 ? "confirm blocked" : "confirm"}>
              {unserved.length > 0 && (
                <>
                  <p class="stop">{waitingCardsRule(unserved.map((card) => card.number))}</p>
                  <WaitingCards
                    cards={unserved}
                    dayIsOver={dayIsOver}
                    onUpdate={onUpdate}
                    onDelete={onDelete}
                  />
                </>
              )}
              {unserved.length === 0 && <p>Close this shift? Only an admin can reopen it.</p>}
              <div class="choices">
                {unserved.length === 0 && (
                  <button onClick={onCloseShift}>Yes, close the shift</button>
                )}
                <button ref={keepOpen} class="primary" onClick={() => askToClose(false)}>
                  Keep it open
                </button>
              </div>
            </div>
          ) : (
            <button ref={closeButton} onClick={() => askToClose(true)}>
              Close shift
            </button>
          )}
        </section>
      </div>
    </div>
  );
}

// The form for a card's details. It outlives the card's place in the list, and then says so.
function Correction(props: {
  card: Card;
  moved: boolean;
  onUpdate: UpdateCard;
  onClose: () => void;
}) {
  const { card, moved, onUpdate, onClose } = props;
  return (
    <>
      {moved && (
        <div class="moved">
          <p role="alert">{movedText(card)}</p>
          <button onClick={onClose}>Close without saving</button>
        </div>
      )}
      {/* A distributed card goes back to confirmed in the same save: after a separate Undo, another
          station could distribute it again before the correction was saved. */}
      {card.status !== "deleted" && (
        <CorrectDetails
          card={card}
          onUpdate={(current, changes) =>
            onUpdate(
              current,
              current.status === "distributed" ? { ...changes, status: "confirmed" } : changes,
            )
          }
          onDone={onClose}
        />
      )}
    </>
  );
}

function DistributedRow(props: { card: Card; onUpdate: UpdateCard; correcting: Correcting }) {
  const { card, onUpdate, correcting } = props;
  const moved = card.status !== "distributed";
  return (
    <li class="card-row">
      <Ticket number={card.number} />
      <span class="who">
        <strong class="family">{familyLabel(card)}</strong>
        <span class="details">{distributedDetails(card)}</span>
        <CardNote text={card.other} />
      </span>
      {!moved && !correcting.elsewhere && (
        <span class="row-actions">
          <CorrectButton card={card} correcting={correcting} />
          <button onClick={() => onUpdate(card, { status: "confirmed" })}>
            Undo<ScreenReaderText> distributed, card {card.number}</ScreenReaderText>
          </button>
        </span>
      )}
      {correcting.open && (
        <Correction
          card={card}
          moved={moved}
          onUpdate={onUpdate}
          onClose={() => correcting.onOpen(false)}
        />
      )}
    </li>
  );
}

function LeftRow(props: { card: Card; onUpdate: UpdateCard }) {
  const { card, onUpdate } = props;
  return (
    <li class="card-row">
      <Ticket number={card.number} />
      <Family card={card}>
        <CardNote text={card.other} />
      </Family>
      <StatusLabel status={card.status} />
      <span class="row-actions">
        <button onClick={() => onUpdate(card, { status: "entered" })}>
          Undo<ScreenReaderText> left without food, card {card.number}</ScreenReaderText>
        </button>
      </span>
    </li>
  );
}

function CorrectButton(props: { card: Card; correcting: Correcting }) {
  const { card, correcting } = props;
  // The form is already open in the other list, with what was typed.
  if (correcting.elsewhere) return null;
  return (
    <button aria-expanded={correcting.open} onClick={() => correcting.onOpen(!correcting.open)}>
      Correct details<ScreenReaderText>, card {card.number}</ScreenReaderText>
    </button>
  );
}

// The cards that keep the shift from closing, each with the ways to resolve it.
function WaitingCards(props: {
  cards: Card[];
  dayIsOver: boolean;
  onUpdate: UpdateCard;
  onDelete: ((card: Card) => void) | undefined;
}) {
  const { cards, dayIsOver, onUpdate, onDelete } = props;
  return (
    <ul class="unserved">
      {cards.map((card) => (
        <li key={card.id}>
          <span class="unserved-card">
            <Ticket number={card.number} />
            <span class="family">{familyLabel(card)}</span>
            <StatusLabel status={card.status} />
          </span>
          <span class="choices">
            {dayIsOver && card.status === "entered" && (
              <button onClick={() => onUpdate(card, { status: "called" })}>
                Call back<ScreenReaderText>, card {card.number}</ScreenReaderText>
              </button>
            )}
            <LeftWithoutFoodButton card={card} onUpdate={onUpdate} />
            {onDelete && <DeleteCardButton card={card} onDelete={onDelete} />}
          </span>
        </li>
      ))}
    </ul>
  );
}

const asTyped = (loads: Card["loads"]) => loads.map((load) => (load === null ? "" : String(load)));

function QueueCard(props: { card: Card; onUpdate: UpdateCard; correcting: Correcting }) {
  const { card, onUpdate, correcting } = props;
  // Always three, as stored; only this Family's carts are shown. See ADR 0023 and 0045.
  const [loads, setLoads] = useState(asTyped(card.loads));
  // A card kept here by its correction may be weighed again at another station.
  const savedLoads = card.loads.join();
  useEffect(() => {
    setLoads(asTyped(card.loads));
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only when a saved weight changes, or typed weights would be lost
  }, [savedLoads]);
  // A cart without a weight stops the Family being distributed. See ADR 0039.
  const [stop, setStop] = useState<string | null>(null);
  const carts = cartsShown(card);

  function markDistributed() {
    const check = checkBeforeDistribution(card, parseLoads(loads));
    setStop(check);
    if (!check) {
      void onUpdate(card, { loads: loadsForCarts(loads, carts), status: "distributed" });
    }
  }

  return (
    <li class="queue-card">
      <div class="queue-head">
        <Ticket number={card.number} big />
        <Family card={card} />
        <InfoFrom initials={card.intakeInitials} />
        <StatusLabel status={card.status} />
      </div>
      {/* What to hand over is the point of the card, so it has its own line. */}
      <div class="give">
        <span class="give-label">Give</span>
        <ul>
          <li>
            {card.tefapBags} TEFAP {card.tefapBags === 1 ? "bag" : "bags"}
          </li>
          {card.seniorBox && <li>Senior Box</li>}
          {card.cheese && <li>Cheese</li>}
          {/* A reminder only: nothing is recorded. Wording to be confirmed with the food bank.
            See ADR 0023. */}
          {getsExtras(card.familySize) && <li>Extra meat, deli or bakery</li>}
        </ul>
      </div>
      {card.other && (
        <p class="note-from-desk">
          <strong>Note from the front desk:</strong> {card.other}
        </p>
      )}

      {/* Confirming answers the front desk's call back, once the number and details match. */}
      {card.status === "called" && (
        <div class="choices">
          <button class="primary" onClick={() => onUpdate(card, { status: "confirmed" })}>
            Confirm card {card.number}
          </button>
          <CorrectButton card={card} correcting={correcting} />
        </div>
      )}

      {/* The weights live here, not in ConfirmedCard, so that undoing the confirmation does
          not lose what was typed. */}
      {card.status === "confirmed" && (
        <ConfirmedCard
          card={card}
          carts={carts}
          loads={loads}
          stop={stop}
          onLoads={(next) => {
            setLoads(next);
            setStop(null);
          }}
          onMarkDistributed={markDistributed}
          onUndoConfirm={() => onUpdate(card, { status: "called" })}
          correcting={correcting}
        />
      )}

      {correcting.open && (
        <Correction
          card={card}
          moved={!inDistributionQueue(card)}
          onUpdate={onUpdate}
          onClose={() => correcting.onOpen(false)}
        />
      )}
    </li>
  );
}

interface ConfirmedCardProps {
  card: Card;
  carts: number;
  loads: string[];
  stop: string | null;
  onLoads: (loads: string[]) => void;
  onMarkDistributed: () => void;
  onUndoConfirm: () => void;
  correcting: Correcting;
}

// What Distribution fills in once a card is confirmed: the weight of each cart.
function ConfirmedCard(props: ConfirmedCardProps) {
  const { card, stop } = props;
  const cardNumber = <ScreenReaderText>, card {card.number}</ScreenReaderText>;
  return (
    <>
      <CartFields loads={props.loads} carts={props.carts} onChange={props.onLoads} />
      <div class="choices">
        <button class="primary" onClick={props.onMarkDistributed}>
          Mark distributed{cardNumber}
        </button>
        <button onClick={props.onUndoConfirm}>Undo confirm{cardNumber}</button>
        <CorrectButton card={card} correcting={props.correcting} />
      </div>
      {/* Red stops, and says what to do. Read out as it appears. */}
      <div class="live" role="alert">
        {stop && <p class="stop">{stop}</p>}
      </div>
    </>
  );
}
