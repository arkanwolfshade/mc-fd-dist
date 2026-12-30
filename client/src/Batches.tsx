import type { ComponentChildren } from "preact";
import { useRef, useState } from "preact/hooks";
import { arrivalLabel, PARTNER_METHODS } from "../../server/rules.js";
import { totalWeight } from "../../server/summary.js";
import { api, errorText } from "./api.js";
import { ErrorMessage, ScreenReaderText } from "./Controls.js";
import {
  DeleteCardButton,
  familyLabel,
  PendingNumber,
  SeniorBoxAndCheese,
  StatusLabel,
  TakenCard,
} from "./CardActions.js";
import { choosePartner, EMPTY_PARTNER_FORM, partnerFormView, preparePartnerCard } from "./forms.js";
import type { PartnerForm } from "./forms.js";
import type { PendingCard, ShiftView } from "./pending.js";
import type { Card, Numbering, Submit } from "./types.js";

export function ReturnedBatches(props: { shift: ShiftView; submit: Submit }) {
  const { shift, submit } = props;
  const [weight, setWeight] = useState("");
  const [error, setError] = useState("");
  const saving = useRef(false);

  async function add(event: Event) {
    event.preventDefault();
    // The weight stays until the answer, so pressing again before it would add the weight twice.
    if (saving.current) return;
    // The server refuses it too; saying so here keeps it out of the queue of writes.
    if (!(Number(weight) > 0)) {
      setError("Enter a returned weight above 0 lb.");
      return;
    }
    setError("");
    saving.current = true;
    try {
      await submit({
        kind: "returned",
        method: "POST",
        url: `/api/shifts/${shift.id}/returned-batches`,
        body: { clientId: crypto.randomUUID(), weight: Number(weight) },
        label: `Returned batch (${weight} lb)`,
      });
      setWeight("");
    } catch (failure) {
      setError(errorText(failure, "Could not save that"));
    } finally {
      saving.current = false;
    }
  }

  async function remove(id: number) {
    setError("");
    try {
      await api("DELETE", `/api/returned-batches/${id}`);
    } catch (failure) {
      setError(errorText(failure, "Could not save that"));
    }
  }

  return (
    <section class="panel">
      <h2>Returned items ({shift.returnedBatches.length + shift.pendingReturned.length})</h2>
      <form class="row end" onSubmit={add}>
        <label>
          Weight (lb)
          <input
            type="number"
            inputmode="decimal"
            min="0"
            step="any"
            required
            value={weight}
            onInput={(e) => setWeight(e.currentTarget.value)}
          />
        </label>
        <button type="submit">Add returned weight</button>
      </form>
      <ErrorMessage text={error} />
      <ul class="cards">
        {shift.returnedBatches.map((batch) => (
          <li key={batch.id}>
            <span>{batch.weight} lb</span>
            <button onClick={() => remove(batch.id)}>
              Remove<ScreenReaderText> the returned weight of {batch.weight} lb</ScreenReaderText>
            </button>
          </li>
        ))}
        {shift.pendingReturned.map((batch) => (
          <li key={batch.id}>
            <span>{batch.weight} lb · waiting to send</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// A partner Family in the list: saved, or still waiting to be sent after an outage.
function PartnerRow(props: {
  card: Pick<Card, "familySize" | "arrivalMethod"> & { number: number | null };
  weight: number;
  waiting?: boolean;
  deleted?: boolean;
  // Given for a waiting card whose typed number was taken.
  taken?: { id: string; onRetake: (id: string) => void };
  // Given for a saved card that an admin may delete.
  deleteButton?: ComponentChildren;
}) {
  const { card, weight, waiting, deleted, taken, deleteButton } = props;
  const rowClass = waiting ? "card-row pending-card" : "card-row";
  return (
    <li class={deleted ? "card-row deleted" : rowClass}>
      <PendingNumber number={card.number} />
      <span class="who">
        <strong class="family">{familyLabel(card)}</strong>
        <span class="details">{arrivalLabel(card.arrivalMethod)}</span>
      </span>
      <span class="weight">{weight} lb</span>
      {waiting && taken && (
        <TakenCard id={taken.id} number={card.number} onRetake={taken.onRetake} />
      )}
      {waiting && !taken && <span class="status pending">waiting to send</span>}
      {deleted && <StatusLabel status="deleted" />}
      {deleteButton && <span class="row-actions">{deleteButton}</span>}
    </li>
  );
}

// Newest first, with those not sent yet on top.
function PartnerList(props: {
  pending: PendingCard[];
  cards: Card[];
  onDelete: ((card: Card) => void) | undefined;
  onRetake: (id: string) => void;
}) {
  const { pending, cards, onDelete, onRetake } = props;
  return (
    <ul class="cards">
      {pending.map((card) => (
        <PartnerRow
          key={card.id}
          card={card}
          weight={totalWeight(card.loads)}
          waiting
          taken={card.taken ? { id: card.id, onRetake } : undefined}
        />
      ))}
      {[...cards].reverse().map((card) => (
        <PartnerRow
          key={card.id}
          card={card}
          weight={card.totalWeight}
          deleted={card.status === "deleted"}
          deleteButton={
            onDelete &&
            card.status !== "deleted" && <DeleteCardButton card={card} onDelete={onDelete} />
          }
        />
      ))}
    </ul>
  );
}

// The partner Families who go through the queue, so that no one enters them again. See ADR 0060.
function FrontDeskPartners(props: { cards: Card[] }) {
  return (
    <div class="front-desk-partners">
      <h3>Entered at the front desk</h3>
      <p class="hint">Do not enter these Families again. Serve them from the queue.</p>
      <ul class="cards">
        {props.cards.map((card) => (
          <li key={card.id} class="card-row">
            <PendingNumber number={card.number} />
            <span class="who">
              <strong class="family">{familyLabel(card)}</strong>
              <span class="details">{arrivalLabel(card.arrivalMethod)}</span>
              {/* Under the Family, because beside it there is no room in the side column. */}
              <StatusLabel status={card.status} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Each Door Dash or Helping Hands Family entered here is its own card, saved as distributed. They
// did not pass the intake computers, so they carry no initials. See ADR 0023.
export function PartnerCards(props: {
  shift: ShiftView;
  submit: Submit;
  onSaved: (card: Card) => void;
  onDelete: ((card: Card) => void) | undefined;
  numbering: Numbering;
}) {
  const { shift, submit, onSaved, onDelete, numbering } = props;
  const [form, setForm] = useState<PartnerForm>(EMPTY_PARTNER_FORM);
  const [error, setError] = useState("");
  const saving = useRef(false);

  const { partner, number, familySize, seniorBox, cheese, loads } = form;
  const { size, bags, carts, partnerCards, frontDeskCards, pendingPartnerCards, count } =
    partnerFormView(form, shift);

  function change(changes: Partial<PartnerForm>) {
    setForm((current) => ({ ...current, ...changes }));
  }

  async function add(event: Event) {
    event.preventDefault();
    // As for a returned weight: pressing again before the answer would add the Family twice.
    if (saving.current) return;
    const prepared = preparePartnerCard(form, shift.id, numbering.connected);
    if (!prepared.ok) {
      setError(prepared.error);
      return;
    }
    setError("");
    saving.current = true;
    try {
      const result = await submit(prepared.write);
      // Shown at once, as on the front desk, rather than waiting for the live update.
      if (result.status === "sent") {
        onSaved(result.data as Card);
      }
      setForm(EMPTY_PARTNER_FORM);
    } catch (failure) {
      setError(errorText(failure, "Could not save that"));
    } finally {
      saving.current = false;
    }
  }

  return (
    <section class="panel">
      {/* Closed until needed, so it doesn't take the side column through the busy hours. Left
          to the browser, so a re-render doesn't close it while Families are being entered. */}
      <details class="disclosure">
        <summary>
          <h2>End of shift: Door Dash and Helping Hands ({count})</h2>
        </summary>
        <div class="disclosure-body">
          {frontDeskCards.length > 0 && <FrontDeskPartners cards={frontDeskCards} />}
          <form class="stack" onSubmit={add}>
            <div class="choices">
              {PARTNER_METHODS.map((option) => (
                <button
                  type="button"
                  key={option}
                  class={partner === option ? "selected" : ""}
                  aria-pressed={partner === option}
                  onClick={() => change(choosePartner(option))}
                >
                  {arrivalLabel(option)}
                </button>
              ))}
            </div>
            <div class="row aligned">
              <label>
                Card #
                <input
                  type="number"
                  inputmode="numeric"
                  min="1"
                  required={!numbering.connected}
                  value={number}
                  onInput={(e) => change({ number: e.currentTarget.value })}
                />
              </label>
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
                <strong class="count">{size > 0 ? bags : "–"}</strong>
              </div>
            </div>
            <SeniorBoxAndCheese
              seniorBox={seniorBox}
              cheese={cheese}
              noSeniorBox={partner === "DD"}
              onChange={change}
            />
            {carts > 0 && (
              <CartFields
                loads={loads}
                carts={carts}
                onChange={(next) => change({ loads: next })}
              />
            )}
            <ErrorMessage text={error} />
            <button type="submit">
              Add partner Family{Number(number) ? `, card ${number}` : ""}
            </button>
          </form>
          <PartnerList
            pending={pendingPartnerCards}
            cards={partnerCards}
            onDelete={onDelete}
            onRetake={numbering.onRetake}
          />
        </div>
      </details>
    </section>
  );
}

// One weight for each cart the Family gets. See ADR 0023.
export function CartFields(props: {
  loads: string[];
  carts: number;
  onChange: (loads: string[]) => void;
}) {
  const { loads, carts, onChange } = props;
  return (
    <div class="row">
      {loads.slice(0, carts).map((load, index) => (
        // Carts are in a fixed order, so the position is a stable key.
        // oxlint-disable-next-line react/no-array-index-key
        <label key={index}>
          Cart {index + 1} (lb)
          <input
            type="number"
            inputmode="decimal"
            min="0"
            step="any"
            value={load}
            onInput={(e) => {
              const value = e.currentTarget.value;
              onChange(loads.map((old, i) => (i === index ? value : old)));
            }}
          />
        </label>
      ))}
    </div>
  );
}
