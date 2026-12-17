import type { ComponentChildren } from "preact";
import { useId, useState } from "preact/hooks";
import { ARRIVAL_METHODS, arrivalLabel, tefapBags } from "../../server/rules.js";
import { errorText } from "./api.js";
import {
  cardDetails,
  CorrectDetails,
  DeleteCardButton,
  Family,
  InitialsField,
  SeniorBoxAndCheese,
  StatusLabel,
  Ticket,
} from "./CardActions.js";
import { EMPTY_FORM, formAfterSave, frontDeskView, prepareCard, untouchedSince } from "./forms.js";
import { ErrorMessage, ScreenReaderText } from "./Controls.js";
import { HelpPopout } from "./HelpPopout.js";
import type { CardForm, SavedCard } from "./forms.js";
import type { HelpTopic } from "./help-topics.js";
import type { ShiftView } from "./pending.js";
import type { Card, Submit, UpdateCard } from "./types.js";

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

export function FrontDesk(props: {
  shift: ShiftView;
  submit: Submit;
  onSaved: (card: Card) => void;
  onUpdate: UpdateCard;
  // Given only to admins.
  onDelete: ((card: Card) => void) | undefined;
  // The initials to start with, and where to keep them after each save. See ADR 0024.
  keptInitials: string;
  onKeepInitials: (initials: string) => void;
  // False while another front desk is open, so that the number is typed. See ADR 0047.
  suggestNumbers: boolean;
}) {
  const { shift, submit: submitWrite, onSaved, onUpdate, onDelete } = props;
  const [form, setForm] = useState<CardForm>(() => ({
    ...EMPTY_FORM,
    initials: props.keptInitials,
  }));
  // Numbers still being saved, so that the next card is not offered one of them.
  const [saving, setSaving] = useState<number[]>([]);
  const [error, setError] = useState("");
  // The last card saved, confirmed under the form.
  const [saved, setSaved] = useState<SavedCard | null>(null);
  // The card whose details are open for correction, if any.
  const [correcting, setCorrecting] = useState<number | null>(null);
  const id = useId();
  const ids = { number: `${id}-number`, operator: `${id}-operator`, boxes: `${id}-boxes` };

  const { number, familySize, method, initials, typedInitials, seniorBox, cheese, other } = form;
  const size = Number(familySize);
  const { suggested: next, cards, pendingCards, knownInitials } = frontDeskView(shift, saving);
  const suggested = props.suggestNumbers ? next : null;

  function change(changes: Partial<CardForm>) {
    setForm((current) => ({ ...current, ...changes }));
  }

  async function submit(event: Event) {
    event.preventDefault();
    const prepared = prepareCard(form, shift.id, suggested);
    if (!prepared.ok) {
      setError(prepared.error);
      return;
    }
    setError("");
    const entry = form;
    const { cardNumber, label } = prepared;
    // Cleared at once, so that the next family can be typed while this card saves.
    setForm(formAfterSave(entry));
    props.onKeepInitials(entry.initials);
    setSaving((current) => [...current, cardNumber]);
    try {
      const result = await submitWrite(prepared.write);
      if (result.status === "sent") {
        onSaved(result.data as Card);
      }
      setSaved(prepared.saved);
    } catch (failure) {
      setSaved(null);
      const reason = errorText(failure, "please try again");
      setError(`${label} was not saved: ${reason}`);
      // The details come back for correction, unless the next family is already being typed.
      setForm((current) => (untouchedSince(current, entry) ? entry : current));
    } finally {
      setSaving((current) => {
        const index = current.indexOf(cardNumber);
        return current.filter((_, position) => position !== index);
      });
    }
  }

  return (
    <div class="columns">
      <form class="panel" onSubmit={submit}>
        <h2>New card</h2>
        {/* The number the card will be saved with, as the ticket in the family's hand. */}
        <div class="next-card">
          {Number(number) || suggested ? (
            <Ticket number={Number(number) || (suggested as number)} big />
          ) : null}
          <span class="hint">
            {number
              ? "Card number typed below"
              : suggested
                ? "Next card number. Type another below to change it."
                : "Another front desk is open. Type the number from the ticket below."}
          </span>
        </div>

        {/* Asked first: the radio person knows which operator they are talking to before any
            details are read out. */}
        <div>
          <NameLine topic="info-from">
            <span id={ids.operator}>Intake operator</span>
          </NameLine>
          <InitialsField
            nameId={ids.operator}
            known={knownInitials}
            initials={initials}
            typed={typedInitials}
            onChange={change}
          />
        </div>

        <div class="row aligned">
          <div class="field">
            <NameLine topic="card-number">
              <label for={ids.number}>Card #</label>
            </NameLine>
            <input
              id={ids.number}
              type="number"
              inputmode="numeric"
              min="1"
              required={!suggested}
              placeholder={suggested ? String(suggested) : ""}
              value={number}
              onInput={(e) => change({ number: e.currentTarget.value })}
            />
          </div>
          <label>
            # in Family
            <input
              type="number"
              inputmode="numeric"
              min="1"
              max="100"
              required
              value={familySize}
              onInput={(e) => change({ familySize: e.currentTarget.value })}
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
        </div>

        <fieldset>
          <legend>Location or transport</legend>
          <div class="choices">
            {ARRIVAL_METHODS.map((option) => (
              <button
                type="button"
                key={option}
                class={method === option ? "selected" : ""}
                aria-pressed={method === option}
                onClick={() => change({ method: option })}
              >
                {arrivalLabel(option)}
              </button>
            ))}
          </div>
        </fieldset>

        <div>
          <NameLine topic="boxes">
            <span id={ids.boxes}>For seniors</span>
          </NameLine>
          <div role="group" aria-labelledby={ids.boxes}>
            <SeniorBoxAndCheese seniorBox={seniorBox} cheese={cheese} onChange={change} />
          </div>
        </div>

        {/* Not `required`, which would show the browser's own message rather than the
            form's. See ADR 0046. */}
        <label>
          {method === "Other" ? "Other (describe location or transport)" : "Other"}
          <input
            value={other}
            maxLength={500}
            aria-required={method === "Other"}
            onInput={(e) => change({ other: e.currentTarget.value })}
          />
        </label>

        <ErrorMessage text={error} />
        <button class="primary" type="submit">
          Save card {Number(number) || suggested || ""}
        </button>
        {/* Always present, so that the first saved card is read out too. */}
        <div class="live" role="status">
          {saved && (
            <p class="saved">
              <Ticket number={saved.number} /> Saved: Family of {saved.familySize},{" "}
              {cardDetails(saved)}
            </p>
          )}
        </div>
      </form>

      <section class="panel">
        <h2>Cards ({cards.length})</h2>
        <ul class="cards">
          {pendingCards.map((card) => (
            <li class="card-row pending-card" key={card.id}>
              <Ticket number={card.number} />
              <Family card={card} />
              <span class="status pending">waiting to send</span>
            </li>
          ))}
          {[...cards].reverse().map((card) => (
            <li class="card-row" key={card.id}>
              <Ticket number={card.number} />
              <Family card={card} />
              <StatusLabel status={card.status} />
              <span class="row-actions">
                {/* "Call back" is the radio call to distribution. */}
                {card.status === "entered" && (
                  <button class="primary" onClick={() => onUpdate(card, { status: "called" })}>
                    Call back<ScreenReaderText> card {card.number}</ScreenReaderText>
                  </button>
                )}
                {/* Once called back the card is Distribution's to correct. See ADR 0024. */}
                {card.status === "entered" && (
                  <button
                    aria-expanded={correcting === card.id}
                    onClick={() => setCorrecting(correcting === card.id ? null : card.id)}
                  >
                    Correct details<ScreenReaderText>, card {card.number}</ScreenReaderText>
                  </button>
                )}
                {card.status === "called" && (
                  <button onClick={() => onUpdate(card, { status: "entered" })}>
                    Undo call back<ScreenReaderText> card {card.number}</ScreenReaderText>
                  </button>
                )}
                {onDelete && <DeleteCardButton card={card} onDelete={onDelete} />}
              </span>
              {correcting === card.id && card.status === "entered" && (
                <CorrectDetails
                  card={card}
                  onUpdate={onUpdate}
                  onDone={() => setCorrecting(null)}
                  knownInitials={knownInitials}
                />
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
