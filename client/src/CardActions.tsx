import type { ComponentChildren } from "preact";
import { arrivalLabel } from "../../server/rules.js";
import type { ArrivalMethod, CardStatus } from "../../server/rules.js";
import { ConfirmButton, ScreenReaderText } from "./Controls.js";
import { toggleSeniorBox } from "./state.js";
import type { Card, UpdateCard } from "./types.js";

// The words volunteers use: the front desk calls back, distribution confirms and distributes.
const STATUS_LABELS: Record<CardStatus, string> = {
  entered: "Waiting",
  called: "Called back",
  confirmed: "Confirmed",
  distributed: "Distributed",
  left: "Left without food",
};

export function StatusLabel(props: { status: CardStatus }) {
  return <span class={`status ${props.status}`}>{STATUS_LABELS[props.status]}</span>;
}

// A button that is either picked or not, as one choice among several.
export function ChoiceButton(props: {
  selected: boolean;
  onClick: () => void;
  children: ComponentChildren;
}) {
  return (
    <button
      type="button"
      class={props.selected ? "selected" : ""}
      aria-pressed={props.selected}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

// Cheese comes only with a Senior Box, so its button stays off until the box is ticked.
// `noSeniorBox` keeps both off, for a Door Dash Family (ADR 0023).
export function SeniorBoxAndCheese(props: {
  seniorBox: boolean;
  cheese: boolean;
  noSeniorBox?: boolean;
  onChange: (changes: { seniorBox?: boolean; cheese?: boolean }) => void;
}) {
  const { seniorBox, cheese, noSeniorBox, onChange } = props;
  return (
    <div class="choices extras">
      <button
        type="button"
        class={seniorBox ? "selected" : ""}
        aria-pressed={seniorBox}
        disabled={noSeniorBox}
        onClick={() => onChange(toggleSeniorBox({ seniorBox, cheese }))}
      >
        Senior Box
      </button>
      <button
        type="button"
        class={cheese ? "selected" : ""}
        aria-pressed={cheese}
        disabled={!seniorBox}
        onClick={() => onChange({ cheese: !cheese })}
      >
        Cheese
      </button>
    </div>
  );
}

// The Family's card number, drawn as the claim-check ticket they hold.
export function Ticket(props: { number: number; big?: boolean }) {
  return <span class={props.big ? "ticket big" : "ticket"}>{props.number}</span>;
}

export function familyLabel(card: { familySize: number }): string {
  return `Family of ${card.familySize}`;
}

// For example "Walk, Senior Box and Cheese". Cheese only ever comes with a Senior Box.
export function cardDetails(card: {
  arrivalMethod: ArrivalMethod;
  seniorBox: boolean;
  cheese: boolean;
}): string {
  const extras = card.cheese ? " and Cheese" : "";
  return `${arrivalLabel(card.arrivalMethod)}${card.seniorBox ? `, Senior Box${extras}` : ""}`;
}

// Who at the front desk took the Family's details. See ADR 0024.
export function InfoFrom(props: { initials: string | null }) {
  if (!props.initials) return null;
  return <span class="info-from">Intake: {props.initials}</span>;
}

// Name and details stacked, as each row and card shows them.
export function Family(props: {
  card: { familySize: number; arrivalMethod: ArrivalMethod; seniorBox: boolean; cheese: boolean };
}) {
  return (
    <span class="who">
      <strong class="family">{familyLabel(props.card)}</strong>
      <span class="details">{cardDetails(props.card)}</span>
    </span>
  );
}

// Recorded instead of serving the family, so they count only on their own line. See ADR 0019.
export function LeftWithoutFoodButton(props: { card: Card; onUpdate: UpdateCard }) {
  const { card, onUpdate } = props;
  return (
    <ConfirmButton
      label={
        <>
          Left without food<ScreenReaderText>, card {card.number}</ScreenReaderText>
        </>
      }
      question={`Record #${card.number} as left without food?`}
      yes="Yes, left without food"
      onYes={() => void onUpdate(card, { status: "left" })}
    />
  );
}

export function DeleteCardButton(props: { card: Card; onDelete: (card: Card) => void }) {
  const { card, onDelete } = props;
  return (
    <ConfirmButton
      label={
        <>
          Delete<ScreenReaderText> card {card.number}</ScreenReaderText>
        </>
      }
      question={`Delete card #${card.number}? This cannot be undone.`}
      yes="Yes, delete"
      onYes={() => onDelete(card)}
    />
  );
}
