# 0051. Unit-test the station's hooks in a simulated DOM

- **Status:** Accepted
- **Date:** 2026-12-17

## Context

`Station` in `client/src/Station.tsx` holds the station's outbox, live connection, timers and page chrome in one function. A code triage on 2026-12-17 found it the repository's main hotspot: about 400 lines, cyclomatic complexity 77, and 25 changes in 90 days. Splitting it moves the outbox and live-sync wiring into Preact hooks in plain `.ts` files.

Until now the client had no DOM test environment. Decision logic lived in plain `.ts` files with unit tests, and the `.tsx` screens were covered only by the browser tests in `e2e/`. Unit coverage counts every `.ts` file in `client/src`, so code moved from a screen into a hook file counts against the 96% floor, which line coverage then fell under (95.4%). A hook cannot be unit-tested without a component to run it in, and a component needs a DOM.

## Decision

- **Hooks are unit-tested in a simulated DOM.** A test file for a hook starts with `// @vitest-environment happy-dom`. Every other test file keeps the default Node environment.
- **One new dev dependency: `happy-dom`**, pinned exactly. Hooks run through `renderHook` in `client/src/test-support.ts`, which uses Preact's own `preact/test-utils` (`act`). No testing library is added.
- **Hook files keep the coverage floor.** Like any other `.ts` file in `client/src`, they are measured, and the 96% floor applies to them.
- **Screens stay as they were.** The `.tsx` screens are still covered by the browser tests, not unit tests. A hook test covers what a hook decides; whether stations agree across a dropout is still checked end to end.

## Alternatives considered

- **Leave hook files out of coverage, as the screens are.** No new dependency, and the code is measured exactly as it was inside `Station.tsx`, by the browser tests only. Not chosen: the outbox's callbacks (what is applied, what is recorded as made here, what is shown as refused) are worth fast, exact tests of their own.
- **`@testing-library/preact`.** Adds a `renderHook` and DOM queries, but is a second dependency for about ten lines of helper, and its declared Preact support (`>=10`) is not tested against Preact 11.
- **jsdom.** Fuller, but larger and slower to start than happy-dom, and nothing here needs layout or navigation.
- **Keep the code in `Station.tsx`.** Keeps coverage where it was, but leaves the hotspot in place.

## Consequences

- Hook logic can be tested directly and quickly, without starting a server or a browser.
- happy-dom is not a real browser: a hook test says nothing about layout, focus or a real WebSocket. Those stay with the browser tests.
- One more dev dependency to keep updated; Dependabot handles it like the others (ADR 0044).
- A hook file that cannot reach the floor needs tests, not an exclusion. Revisit if a hook needs things happy-dom does not provide.
