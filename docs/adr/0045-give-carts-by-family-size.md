# 0045. Give carts by family size

- **Status:** Accepted
- **Date:** 2026-12-07
- **Amended:** 2026-12-22. The server now refuses TEFAP bags set by hand from anyone but an admin, on a new card or a change. Before, any station login could set them through the API. It also refuses a card number changed by Distribution, whose form never offered it.

## Context

ADR 0023 gave each Family as many carts as TEFAP bags: 1 cart for 1 to 4 people, 2 for 5 to 8, and 3 for 9 or more. Testers found that the food bank packs carts by a different table. Issue #109 gives it:

> 1 cart = Families of up to 4\
> 5 = extra TEFAP bag\
> 6 = extra TEFAP bag + extra meat/deli/bakery\
> 7 = extra TEFAP bag + extra meat/deli/bakery
>
> 2 carts = Families of 8\
> 9-11 = extra TEFAP bag & extra meat/deli/bakery
>
> 3 carts = Families of 12\
> 13+ = extra meat/deli/bakery

Each cart line covers the sizes listed under it until the next cart line, so a Family of 5 to 7 still gets 1 cart. The maintainer confirmed this reading. The TEFAP bags in the table match the rule the app already uses (`tefapBags`: 1 to 4 people get 1 bag, 5 to 8 get 2, 9 or more get 3), so only the carts change. The extra meat, deli or bakery is the reminder on Distribution's queue card (ADR 0023, amendment of 2026-12-07).

## Decision

- **Carts follow the Family's size:** 1 to 7 people get 1 cart, 8 to 11 get 2, and 12 or more get 3. `cartCount` in `server/rules.ts` takes the family size. The server, the queue card, the partner form and the wall display all use it, so they agree.
- **This replaces ADR 0023's "as many carts as TEFAP bags".** TEFAP bags are unchanged.
- **The TEFAP override no longer changes the carts.** An admin can still set the bags by hand through the API; the carts stay those of the Family's size.
- **A correction counts at once:** When the family size changes, the server checks the weights against the carts of the new size.
- **No data migration:** The only data so far is test data, so no card is rewritten. The cart columns stay `load_1` to `load_3`.

## Alternatives considered

- **Keep carts equal to TEFAP bags:** The least change, but it does not match how the food bank packs. A Family of 5 to 7 would be asked to weigh a second cart it does not get, and a Family of 9 to 11 a third.
- **Let the TEFAP override set the carts too:** Keeps the override's old effect, but the override is about bags, and carts no longer follow bags.
- **Let Distribution choose the number of carts:** More flexible, but the food bank's table already fixes the carts by size, and ADR 0023 found that a free choice lets a cart be forgotten.

## Consequences

- A Family of 5 to 7 now weighs one cart, and a Family of 9 to 11 two. The totals and the cards CSV are unchanged in form.
- A test card saved before this change may hold a weight for a cart its size no longer gets. The server refuses any further change to it, such as **Undo** or a correction, until that weight is cleared. **Mark distributed** clears it on a confirmed card, because it sends only the carts shown. Since no real data exists, nothing migrates these cards.
- A write queued on a device running an older version could be refused if it holds weights for more carts than the Family now gets. The station shows the refused write, as for any other refusal.

## Amendment, 2026-12-28

Correcting a Family's size no longer conflicts with the weights already recorded (issue 214). A weight records what left the building, so the size must not change it.

- **Recorded weights stay:** When a Family is corrected to a size with fewer carts, every weight stays on the card and in the totals. The queue card shows each of those carts, so a volunteer can correct or clear a weight. Before, the server refused the correction, so a Family already served could not be made smaller.
- **The size still sets what must be weighed:** Every cart that the size gives needs a weight before the card is distributed (ADR 0039). A new weight for a cart past those is still refused, and so is one that was cleared and entered again.
- **Not chosen, dropping the extra weights:** The correction would go through, but the shift's total would come out too low, with nothing to say so.
- **Not chosen, asking the volunteer to enter the weights again:** Nothing about the food has changed, and adding two carts together by hand invites mistakes.

This replaces "the server checks the weights against the carts of the new size" above, and the consequence about cards saved before this ADR: such a card can now be changed.
