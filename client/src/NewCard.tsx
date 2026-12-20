import type { ComponentChildren } from "preact";
import { useId } from "preact/hooks";
import { ARRIVAL_METHODS, arrivalLabel, tefapBags } from "../../server/rules.js";
import { cardDetails, InitialsField, SeniorBoxAndCheese, Ticket } from "./CardActions.js";
import { ErrorMessage, ScreenReaderText } from "./Controls.js";
import type { CardForm, SavedCard } from "./forms.js";
import type { HelpTopic } from "./help-topics.js";
import { HelpPopout } from "./HelpPopout.js";
import { useCardForm } from "./useCardForm.js";
import type { CardFormOptions } from "./useCardForm.js";

interface FieldProps {
  form: CardForm;
  onChange: (changes: Partial<CardForm>) => void;
}

// The front desk's form for the next Family's card.
export function NewCard(props: CardFormOptions & { knownInitials: string[] }) {
  const { connected } = props.numbering;
  const { form, change, error, save, saved } = useCardForm(props);
  const typed = Number(form.number) || null;

  function submit(event: Event) {
    event.preventDefault();
    void save();
  }

  return (
    <form class="panel" onSubmit={submit}>
      <h2>New card</h2>
      <NextNumber typed={typed} connected={connected} />
      <Operator form={form} onChange={change} known={props.knownInitials} />
      <div class="row aligned">
        {/* Typed from the stack while offline, since only the server can give a number. */}
        {(!connected || form.number !== "") && (
          <NumberField form={form} onChange={change} required={!connected} />
        )}
        <FamilySize form={form} onChange={change} />
      </div>
      <Arrival form={form} onChange={change} />
      <Boxes form={form} onChange={change} />
      <OtherField form={form} onChange={change} />
      <ErrorMessage text={error} />
      <button class="primary" type="submit">
        Save card {typed ?? ""}
      </button>
      {/* Always present, so that the first saved card is read out too. */}
      <div class="live" role="status">
        {saved && <SavedMessage saved={saved} />}
      </div>
    </form>
  );
}

// A field's name with its ? right after it, so the ? clearly belongs to that field. The ? sits
// outside the name, which keeps the field's accessible name as it is. See ADR 0038.
function NameLine(props: { topic: HelpTopic; children: ComponentChildren }) {
  return (
    <div class="name-line">
      {props.children}
      <HelpPopout topic={props.topic} />
    </div>
  );
}

// The server gives the card its number when it is saved. Only a number typed while offline is
// shown before then. See ADR 0049.
function NextNumber(props: { typed: number | null; connected: boolean }) {
  const { typed, connected } = props;
  return (
    <div class="next-card">
      {typed ? <Ticket number={typed} big /> : null}
      <span class="hint">
        {typed
          ? "Card number typed below"
          : connected
            ? "The card's number is given when you save it."
            : "Offline: type the number from the card stack below."}
      </span>
    </div>
  );
}

// Asked first: the radio person knows which operator they are talking to before any details are
// read out.
function Operator(props: FieldProps & { known: string[] }) {
  const nameId = useId();
  return (
    <div>
      <NameLine topic="info-from">
        <span id={nameId}>Intake operator</span>
      </NameLine>
      <InitialsField
        nameId={nameId}
        known={props.known}
        initials={props.form.initials}
        typed={props.form.typedInitials}
        onChange={props.onChange}
      />
    </div>
  );
}

function NumberField(props: FieldProps & { required: boolean }) {
  const id = useId();
  return (
    <div class="field">
      <NameLine topic="card-number">
        <label for={id}>Card #</label>
      </NameLine>
      <input
        id={id}
        type="number"
        inputmode="numeric"
        min="1"
        required={props.required}
        value={props.form.number}
        onInput={(e) => props.onChange({ number: e.currentTarget.value })}
      />
    </div>
  );
}

function FamilySize(props: FieldProps) {
  const size = Number(props.form.familySize);
  return (
    <>
      <label>
        # in Family
        <input
          type="number"
          inputmode="numeric"
          min="1"
          max="100"
          required
          value={props.form.familySize}
          onInput={(e) => props.onChange({ familySize: e.currentTarget.value })}
        />
      </label>
      <div class="tefap">
        TEFAP bags
        <strong class="count">
          {size > 0 ? (
            tefapBags(size)
          ) : (
            <>
              <span aria-hidden="true">–</span>
              <ScreenReaderText>shown once the family size is entered</ScreenReaderText>
            </>
          )}
        </strong>
      </div>
    </>
  );
}

function Arrival(props: FieldProps) {
  const { method } = props.form;
  return (
    <fieldset>
      <legend>Location or transport</legend>
      <div class="choices">
        {ARRIVAL_METHODS.map((option) => (
          <button
            type="button"
            key={option}
            class={method === option ? "selected" : ""}
            aria-pressed={method === option}
            onClick={() => props.onChange({ method: option })}
          >
            {arrivalLabel(option)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Boxes(props: FieldProps) {
  const { seniorBox, cheese } = props.form;
  const nameId = useId();
  return (
    <div>
      <NameLine topic="boxes">
        <span id={nameId}>For seniors</span>
      </NameLine>
      <div role="group" aria-labelledby={nameId}>
        <SeniorBoxAndCheese seniorBox={seniorBox} cheese={cheese} onChange={props.onChange} />
      </div>
    </div>
  );
}

// Not `required`, which would show the browser's own message rather than the form's. See
// ADR 0046.
function OtherField(props: FieldProps) {
  const { method, other } = props.form;
  return (
    <label>
      {method === "Other" ? "Other (describe location or transport)" : "Other"}
      <input
        value={other}
        maxLength={500}
        aria-required={method === "Other"}
        onInput={(e) => props.onChange({ other: e.currentTarget.value })}
      />
    </label>
  );
}

function SavedMessage(props: { saved: SavedCard }) {
  const { saved } = props;
  if (!saved.number) {
    return (
      <p class="saved">
        Saved, but no number yet: it comes when the card reaches the server. Family of{" "}
        {saved.familySize}, {cardDetails(saved)}
      </p>
    );
  }
  return (
    <p class="saved">
      <Ticket number={saved.number} /> Saved: give the Family card {saved.number}. Family of{" "}
      {saved.familySize}, {cardDetails(saved)}
    </p>
  );
}
