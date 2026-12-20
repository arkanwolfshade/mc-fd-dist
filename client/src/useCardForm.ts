import { useState } from "preact/hooks";
import { errorText } from "./api.js";
import { EMPTY_FORM, formAfterSave, prepareCard, untouchedSince } from "./forms.js";
import type { CardForm, SavedCard } from "./forms.js";
import type { Card, Numbering, Submit } from "./types.js";

export interface CardFormOptions {
  shiftId: number;
  submit: Submit;
  onSaved: (card: Card) => void;
  // The initials to start with, and where to keep them after each save. See ADR 0024.
  keptInitials: string;
  onKeepInitials: (initials: string) => void;
  numbering: Numbering;
}

// The New card form: what is typed, what is wrong with it, and the last card saved from it.
export function useCardForm(options: CardFormOptions) {
  const { numbering } = options;
  const [form, setForm] = useState<CardForm>(() => ({
    ...EMPTY_FORM,
    initials: options.keptInitials,
  }));
  const [error, setError] = useState("");
  // The last card saved, confirmed under the form. Its number is the server's, so it may still
  // be on its way. See ADR 0049.
  const [saved, setSaved] = useState<{ details: SavedCard; clientId: string } | null>(null);
  const savedCard = saved && numbering.madeHere.find((made) => made.clientId === saved.clientId);
  const savedNumber = savedCard?.card.number ?? saved?.details.number ?? null;

  function change(changes: Partial<CardForm>) {
    setForm((current) => ({ ...current, ...changes }));
  }

  async function save() {
    const prepared = prepareCard(form, options.shiftId, numbering.connected);
    if (!prepared.ok) {
      setError(prepared.error);
      return;
    }
    setError("");
    const entry = form;
    const { label } = prepared;
    // Cleared at once, so that the next family can be typed while this card saves.
    setForm(formAfterSave(entry));
    options.onKeepInitials(entry.initials);
    try {
      const result = await options.submit(prepared.write);
      if (result.status === "sent") {
        options.onSaved(result.data as Card);
      }
      setSaved({ details: prepared.saved, clientId: prepared.write.body.clientId as string });
    } catch (failure) {
      setSaved(null);
      const reason = errorText(failure, "please try again");
      setError(`${label} was not saved: ${reason}`);
      // The details come back for correction, unless the next family is already being typed.
      setForm((current) => (untouchedSince(current, entry) ? entry : current));
    }
  }

  return { form, change, error, save, saved: saved && { ...saved.details, number: savedNumber } };
}
