import { useState } from "preact/hooks";
import {
  cardRowClass,
  CorrectDetails,
  DeleteCardButton,
  Family,
  InfoFrom,
  PendingNumber,
  StatusLabel,
  TakenCard,
  Ticket,
} from "./CardActions.js";
import { ScreenReaderText } from "./Controls.js";
import type { frontDeskView } from "./forms.js";
import type { Card, Numbering, UpdateCard } from "./types.js";

type View = ReturnType<typeof frontDeskView>;

interface RowProps {
  card: Card;
  justSaved: number | undefined;
  knownInitials: string[];
  onUpdate: UpdateCard;
  // Given only to admins.
  onDelete: ((card: Card) => void) | undefined;
  // Whether this card's details are open for correction.
  correcting: boolean;
  onCorrect: (open: boolean) => void;
}

// The shift's cards at the front desk: those waiting to send, then the newest first.
export function FrontDeskCards(props: {
  view: View;
  numbering: Numbering;
  onUpdate: UpdateCard;
  onDelete: ((card: Card) => void) | undefined;
}) {
  const { numbering, onUpdate, onDelete } = props;
  const { cards, count, pendingCards, knownInitials } = props.view;
  // The card whose details are open for correction, if any.
  const [correcting, setCorrecting] = useState<number | null>(null);
  // The card this desk saved last, so its number is easy to find in a busy list.
  const justSaved = numbering.madeHere.at(-1)?.card.id;
  return (
    <section class="panel">
      <h2>Cards ({count})</h2>
      <ul class="cards desk-cards">
        {pendingCards.map((card) => (
          <PendingRow key={card.id} card={card} onRetake={numbering.onRetake} />
        ))}
        {[...cards].reverse().map((card) => (
          <CardRow
            key={card.id}
            card={card}
            justSaved={justSaved}
            knownInitials={knownInitials}
            onUpdate={onUpdate}
            onDelete={onDelete}
            correcting={correcting === card.id}
            onCorrect={(open) => setCorrecting(open ? card.id : null)}
          />
        ))}
      </ul>
    </section>
  );
}

function PendingRow(props: { card: View["pendingCards"][number]; onRetake: (id: string) => void }) {
  const { card, onRetake } = props;
  return (
    <li class="card-row pending-card">
      <PendingNumber number={card.number} />
      <Family card={card} />
      {card.taken ? (
        <TakenCard id={card.id} number={card.number} onRetake={onRetake} />
      ) : (
        <span class="status pending">waiting to send</span>
      )}
    </li>
  );
}

function CardRow(props: RowProps) {
  const { card, onUpdate } = props;
  return (
    <li class={cardRowClass(card, props.justSaved)}>
      <Ticket number={card.number} />
      <Family card={card}>
        <InfoFrom initials={card.intakeInitials} />
        {card.other.trim() && <span class="desk-note">Note: {card.other}</span>}
      </Family>
      <StatusLabel status={card.status} />
      <RowActions {...props} />
      {props.correcting && card.status === "entered" && (
        <CorrectDetails
          card={card}
          onUpdate={onUpdate}
          onDone={() => props.onCorrect(false)}
          knownInitials={props.knownInitials}
        />
      )}
      {/* Another desk can call the Family back, or an admin delete the card, while it is open. */}
      {props.correcting && card.status !== "entered" && (
        <div class="moved">
          <p role="alert">
            Your correction to card {card.number} was not saved, because{" "}
            {card.status === "deleted"
              ? "the card was deleted."
              : "the card is no longer waiting. Ask distribution to correct it."}
          </p>
          <button onClick={() => props.onCorrect(false)}>OK</button>
        </div>
      )}
    </li>
  );
}

function RowActions(props: RowProps) {
  const { card, onUpdate, onDelete, correcting } = props;
  return (
    <span class="row-actions">
      {/* "Call back" is the radio call to distribution. */}
      {card.status === "entered" && (
        <button class="primary" onClick={() => onUpdate(card, { status: "called" })}>
          Call back<ScreenReaderText> card {card.number}</ScreenReaderText>
        </button>
      )}
      {/* Once called back the card is Distribution's to correct. See ADR 0024. */}
      {card.status === "entered" && (
        <button aria-expanded={correcting} onClick={() => props.onCorrect(!correcting)}>
          Correct details<ScreenReaderText>, card {card.number}</ScreenReaderText>
        </button>
      )}
      {card.status === "called" && (
        <button onClick={() => onUpdate(card, { status: "entered" })}>
          Undo call back<ScreenReaderText> card {card.number}</ScreenReaderText>
        </button>
      )}
      {onDelete && card.status !== "deleted" && (
        <DeleteCardButton card={card} onDelete={onDelete} />
      )}
    </span>
  );
}
