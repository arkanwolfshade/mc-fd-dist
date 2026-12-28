import type { ComponentChildren } from "preact";
import { useId, useState } from "preact/hooks";
import { ARRIVAL_METHODS, arrivalLabel, isPartnerMethod } from "../../server/rules.js";
import type { ArrivalMethod, CardStatus } from "../../server/rules.js";
import { ConfirmButton, NoteField, ScreenReaderText } from "./Controls.js";
import type { CardForm } from "./forms.js";
import { boxesHint, toggleSeniorBox } from "./state.js";
import type { Card, UpdateCard } from "./types.js";

// The words volunteers use: the front desk calls back, distribution confirms and distributes.
const STATUS_LABELS: Record<CardStatus, string> = {
  entered: "Waiting",
  called: "Called back",
  confirmed: "Confirmed",
  distributed: "Distributed",
  left: "Left without food",
  deleted: "Deleted",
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

type Initials = Pick<CardForm, "initials" | "typedInitials">;

interface InitialsFieldProps {
  // The id of the name line that names the group.
  nameId: string;
  known: string[];
  initials: string;
  typed: string;
  onChange: (changes: Initials) => void;
}

// Kept from one card to the next (ADR 0024). Volunteers take turns at intake, so the hint says
// what is chosen and how to switch.
export function InitialsField(props: InitialsFieldProps) {
  const { nameId, known, initials, typed, onChange } = props;
  return (
    <fieldset aria-labelledby={nameId}>
      <div class="info-from">
        <div class="choices">
          {known.map((option) => (
            <ChoiceButton
              key={option}
              selected={initials === option}
              onClick={() => onChange({ initials: option, typedInitials: "" })}
            >
              {option}
            </ChoiceButton>
          ))}
        </div>
        {/* Named here too, since a card still waiting to send has no button for its initials. */}
        {initials && !typed && (
          <span class="hint">{initials} chosen. Tap other initials to switch.</span>
        )}
        <label>
          New initials
          <input
            value={typed}
            maxLength={4}
            autocapitalize="characters"
            autocomplete="off"
            onInput={(e) => {
              const value = e.currentTarget.value;
              onChange({ typedInitials: value, initials: value.trim().toUpperCase() });
            }}
          />
        </label>
      </div>
    </fieldset>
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
  const hint = boxesHint({ seniorBox, noSeniorBox });
  return (
    <>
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
      {/* A faded button alone doesn't say why it won't respond. */}
      {hint && <p class="hint">{hint}</p>}
    </>
  );
}

// The Family's card number, drawn as the claim-check ticket they hold.
// A card's row in a list: the one this desk saved last stands out, and a deleted one is struck
// out. See ADR 0049 and 0050.
export function cardRowClass(card: { id: number; status: CardStatus }, justSaved?: number): string {
  if (card.status === "deleted") return "card-row deleted";
  return card.id === justSaved ? "card-row made-here" : "card-row";
}

export function Ticket(props: { number: number; big?: boolean }) {
  return <span class={props.big ? "ticket big" : "ticket"}>{props.number}</span>;
}

// The number of a card waiting to send: typed from the stack while offline, or none yet because
// the server gives it one when the card arrives. See ADR 0049.
export function PendingNumber(props: { number: number | null }) {
  return props.number ? <Ticket number={props.number} /> : <span class="hint">No number yet</span>;
}

// A waiting card whose typed number went to another card first. It keeps the Family's details
// and asks the server for a new number, which the Family's card must then be swapped for.
export function TakenCard(props: {
  id: string;
  number: number | null;
  onRetake: (id: string) => void;
}) {
  return (
    <>
      <span class="status taken">Card {props.number} is taken</span>
      <button class="primary" onClick={() => props.onRetake(props.id)}>
        Get a new number
        <ScreenReaderText> for the Family that was given card {props.number}</ScreenReaderText>
      </button>
    </>
  );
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
  children?: ComponentChildren;
}) {
  return (
    <span class="who">
      <strong class="family">{familyLabel(props.card)}</strong>
      <span class="details">{cardDetails(props.card)}</span>
      {props.children}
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

export function CorrectDetails(props: {
  card: Card;
  onUpdate: UpdateCard;
  onDone: () => void;
  // Given only at the front desk, which also corrects the card number and who took the details.
  // See ADR 0024.
  knownInitials?: string[];
}) {
  const { card, onUpdate, onDone, knownInitials } = props;
  const [number, setNumber] = useState(String(card.number));
  const [familySize, setFamilySize] = useState(String(card.familySize));
  const [method, setMethod] = useState<ArrivalMethod>(card.arrivalMethod);
  const [seniorBox, setSeniorBox] = useState(card.seniorBox);
  const [cheese, setCheese] = useState(card.cheese);
  const [other, setOther] = useState(card.other);
  const [who, setWho] = useState<Initials>({
    initials: card.intakeInitials ?? "",
    typedInitials: "",
  });
  const operatorId = useId();
  // A partner card stays with its partner: the front desk's choices don't apply to it.
  const isPartner = isPartnerMethod(card.arrivalMethod);

  return (
    <div class="correct">
      {knownInitials && (
        <>
          <label>
            Card #
            <input
              type="number"
              inputmode="numeric"
              min="1"
              value={number}
              onInput={(e) => setNumber(e.currentTarget.value)}
            />
          </label>
          <div>
            <span id={operatorId}>Intake operator</span>
            <InitialsField
              nameId={operatorId}
              known={knownInitials}
              initials={who.initials}
              typed={who.typedInitials}
              onChange={setWho}
            />
          </div>
        </>
      )}
      <label>
        # in Family
        <input
          type="number"
          inputmode="numeric"
          min="1"
          value={familySize}
          onInput={(e) => setFamilySize(e.currentTarget.value)}
        />
      </label>
      {!isPartner && (
        <fieldset>
          <legend>Location or transport</legend>
          <div class="choices">
            {ARRIVAL_METHODS.map((option) => (
              <button
                key={option}
                class={method === option ? "selected" : ""}
                aria-pressed={method === option}
                onClick={() => setMethod(option)}
              >
                {arrivalLabel(option)}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <SeniorBoxAndCheese
        seniorBox={seniorBox}
        cheese={cheese}
        // Left on while ticked, so that a box already there can still be taken off.
        noSeniorBox={card.arrivalMethod === "DD" && !seniorBox}
        onChange={(next) => {
          if (next.seniorBox !== undefined) setSeniorBox(next.seniorBox);
          if (next.cheese !== undefined) setCheese(next.cheese);
        }}
      />
      <NoteField value={other} describesLocation={method === "Other"} onChange={setOther} />
      <button
        class="primary"
        onClick={async () => {
          await onUpdate(card, {
            familySize: Number(familySize),
            arrivalMethod: method,
            seniorBox,
            cheese,
            other,
            // Distribution may not change these, so its form leaves them out.
            ...(knownInitials ? { number: Number(number), intakeInitials: who.initials } : {}),
          });
          onDone();
        }}
      >
        Save correction
      </button>
    </div>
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
