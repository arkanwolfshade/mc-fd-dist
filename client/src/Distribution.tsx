import { useRef, useState } from "preact/hooks";
import { cartsShown, getsExtras, waitingCardsRule } from "../../server/rules.js";
import { CartFields, PartnerCards, ReturnedBatches } from "./Batches.js";
import {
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
  parseLoads,
} from "./state.js";
import type { Card, Numbering, Submit, UpdateCard } from "./types.js";

function distributedDetails(card: Card): string {
  return hasWeight(card.loads) ? `${card.totalWeight} lb` : "no weight";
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
  const { queue, done, left, deleted, unserved } = distributionLists(cards);

  return (
    // The queue is the work of the whole shift, so on a wide screen it gets the wide column and
    // the rest share the narrow one. Stacked, the queue still comes first.
    <div class="columns queue-first">
      <section class="panel">
        <div class="panel-head">
          <h2>Queue ({queue.length})</h2>
          <HelpPopout topic="serving" />
        </div>
        {queue.length === 0 && <p class="notice">No families are waiting.</p>}
        <ul class="cards">
          {queue.map((card) => (
            <QueueCard key={card.id} card={card} onUpdate={onUpdate} />
          ))}
        </ul>
      </section>

      <div class="side-panels">
        <section class="panel">
          <h2>Distributed ({done.length})</h2>
          {done.length + left.length + deleted.length === 0 && (
            <p class="notice">Families marked distributed or left without food are listed here.</p>
          )}
          <ul class="cards">
            {[...done].reverse().map((card) => (
              <DistributedRow key={card.id} card={card} onUpdate={onUpdate} />
            ))}
            {left.map((card) => (
              <li class="card-row" key={card.id}>
                <Ticket number={card.number} />
                <Family card={card} />
                <StatusLabel status={card.status} />
                <span class="row-actions">
                  <button onClick={() => onUpdate(card, { status: "entered" })}>
                    Undo<ScreenReaderText> left without food, card {card.number}</ScreenReaderText>
                  </button>
                </span>
              </li>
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

function DistributedRow(props: { card: Card; onUpdate: UpdateCard }) {
  const { card, onUpdate } = props;
  const [correcting, setCorrecting] = useState(false);
  return (
    <li class="card-row">
      <Ticket number={card.number} />
      <span class="who">
        <strong class="family">{familyLabel(card)}</strong>
        <span class="details">{distributedDetails(card)}</span>
      </span>
      <span class="row-actions">
        <button aria-expanded={correcting} onClick={() => setCorrecting(!correcting)}>
          Correct details<ScreenReaderText>, card {card.number}</ScreenReaderText>
        </button>
        <button onClick={() => onUpdate(card, { status: "confirmed" })}>
          Undo<ScreenReaderText> distributed, card {card.number}</ScreenReaderText>
        </button>
      </span>
      {/* Back to confirmed in the same save: after a separate Undo, another station could distribute
          the card again before the correction was saved. */}
      {correcting && (
        <CorrectDetails
          card={card}
          onUpdate={(current, changes) => onUpdate(current, { ...changes, status: "confirmed" })}
          onDone={() => setCorrecting(false)}
        />
      )}
    </li>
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

function QueueCard(props: { card: Card; onUpdate: UpdateCard }) {
  const { card, onUpdate } = props;
  // Always three, as stored; only this Family's carts are shown. See ADR 0023 and 0045.
  const [loads, setLoads] = useState(card.loads.map((load) => (load === null ? "" : String(load))));
  const [correcting, setCorrecting] = useState(false);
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
          <button aria-expanded={correcting} onClick={() => setCorrecting(!correcting)}>
            Correct details<ScreenReaderText>, card {card.number}</ScreenReaderText>
          </button>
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
          onCorrect={() => setCorrecting(!correcting)}
        />
      )}

      {correcting && (
        <CorrectDetails card={card} onUpdate={onUpdate} onDone={() => setCorrecting(false)} />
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
  correcting: boolean;
  onCorrect: () => void;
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
        <button aria-expanded={props.correcting} onClick={props.onCorrect}>
          Correct details{cardNumber}
        </button>
      </div>
      {/* Red stops, and says what to do. Read out as it appears. */}
      <div class="live" role="alert">
        {stop && <p class="stop">{stop}</p>}
      </div>
    </>
  );
}
