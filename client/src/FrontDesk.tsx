import { frontDeskView } from "./forms.js";
import { FrontDeskCards } from "./FrontDeskCards.js";
import { NewCard } from "./NewCard.js";
import type { ShiftView } from "./pending.js";
import type { Card, UpdateCard } from "./types.js";
import type { CardFormOptions } from "./useCardForm.js";

// The front desk: the form for the next Family's card, beside the shift's cards.
export function FrontDesk(
  props: Omit<CardFormOptions, "shiftId"> & {
    shift: ShiftView;
    onUpdate: UpdateCard;
    // Given only to admins.
    onDelete: ((card: Card) => void) | undefined;
  },
) {
  const { shift, submit, onSaved, onUpdate, onDelete, numbering } = props;
  const view = frontDeskView(shift);
  return (
    <div class="columns">
      <NewCard
        shiftId={shift.id}
        submit={submit}
        onSaved={onSaved}
        keptInitials={props.keptInitials}
        onKeepInitials={props.onKeepInitials}
        numbering={numbering}
        knownInitials={view.knownInitials}
      />
      <FrontDeskCards view={view} numbering={numbering} onUpdate={onUpdate} onDelete={onDelete} />
    </div>
  );
}
