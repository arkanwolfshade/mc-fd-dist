# 0059. Show each card state as a colored label with an icon

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

A card's state was a word with a small dot (ADR 0021). Confirmed and Distributed shared one green and differed only in whether the dot was filled, and Waiting and Deleted had the same gray, hollow dot. The maintainer asked for colors and icons that tell the states apart, and chose the colors on 2026-12-28.

## Decision

- **A label for each state:** the word stays, on a pale colored label with an icon of its own.

  | State | Color | Icon |
  |---|---|---|
  | Waiting | Red | Clock |
  | Called back | Amber | Bell |
  | Confirmed | Blue | Box |
  | Distributed | Green | Check mark |
  | Left without food | Gray | Way out |
  | Deleted | Gray, with the row struck out | Trash can |

- **Waiting is red** because those Families still need calling back. Red also marks problems, so a problem in a list, such as "Card 14 is taken", is a solid red label with a warning sign.
- **Where:** the front desk's list, Distribution's queue, its Distributed list and its closing warning, and the headings of the two groups on the wall display.
- **The label only, not the row:** the ticket stays the one strong color (ADR 0021), and a yellow row still marks the card this desk saved last.
- **Color-blind friendly colors (ADR 0041):** Waiting is orange and Distributed blue, as for alert and go. Confirmed is a solid purple. Two new colors, `--confirmed` and `--confirmed-tint`, have a value in every block.
- **Icons are drawn in the code** (`client/src/CardActions.tsx`), hidden from screen readers, which read the word.

## Measured

Color differences (CIELAB ΔE, Machado 2009 at full severity, protanopia / deuteranopia; under about 10 is hard to tell apart), in color-blind friendly colors:

| Pair | Light | Dark |
|---|---|---|
| A pale purple Confirmed against Distributed, their text | 6 / 7 | 2 / 10 |
| The solid purple label against Distributed's label | 65 / 58 | 58 / 60 |
| The solid purple label against a problem's | 82 / 84 | 76 / 77 |

Text on every label is at least 4.5 to 1 against it.

## Alternatives considered

- **Color the whole row:** easier to see from a few steps away, but early in a shift nearly the whole list would be red, and the card just saved would need another mark.
- **Red for Left without food, gray for Waiting:** keeps red for what went wrong, but the Families who still need something would be the quiet ones.
- **A pale purple Confirmed in color-blind friendly colors:** matches the other labels, but looks the same as Distributed's blue to the people it is for.
- **An icon library:** seven small drawings do not need a dependency.

## Consequences

- Early in a shift most of the front desk's list has a red label.
- The labels are wider than the dots, so in a front desk list narrower than about 520 px the buttons take a line of their own.
- In the usual colors, some pairs look close with red-green color blindness, such as Waiting and Called back (ΔE 7). The icon and the word tell them apart, and the color-blind friendly colors are there for more.
- No volunteer has tried the labels yet, and no one with color blindness.
