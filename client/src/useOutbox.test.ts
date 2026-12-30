// @vitest-environment happy-dom
import { act } from "preact/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "./api.js";
import type { QueuedWrite } from "./outbox.js";
import { renderHook } from "./test-support.js";
import type { Card } from "./types.js";
import { useOutbox } from "./useOutbox.js";

vi.mock("./api.js", async (original) => ({
  ...(await original<typeof import("./api.js")>()),
  api: vi.fn<typeof import("./api.js").api>(),
}));
const send = vi.mocked(api);

function card(number: number, revision = 1): Card {
  return { id: number, number, revision, status: "entered" } as Card;
}

function create(clientId: unknown, number: number): QueuedWrite {
  return {
    id: `write-${number}`,
    kind: "card-create",
    method: "POST",
    url: "/api/cards",
    body: { clientId, number },
    label: `Card ${number}`,
  };
}

function update(number: number): QueuedWrite {
  return {
    id: `update-${number}`,
    kind: "card-update",
    method: "PATCH",
    url: `/api/cards/${number}`,
    cardId: number,
    body: { revision: 1, status: "called" },
    label: `Card ${number}`,
  };
}

// Writes left on the device by an earlier visit, as the outbox finds them at sign-in.
function stored(...writes: QueuedWrite[]) {
  localStorage.setItem("outbox:pat", JSON.stringify(writes));
}

async function station() {
  const applyCard = vi.fn<(card: Card) => void>();
  const onSignedOut = vi.fn<() => void>();
  const hook = await renderHook(() => useOutbox({ username: "pat", applyCard, onSignedOut }));
  return { hook, applyCard, onSignedOut };
}

beforeEach(() => {
  localStorage.clear();
  send.mockReset();
});
afterEach(() => vi.restoreAllMocks());

describe("useOutbox", () => {
  it("keeps one outbox for the whole sign-in, holding this user's waiting writes", async () => {
    stored(create("a", 7), { ...create("b", 8), taken: true });
    const { hook } = await station();
    const first = hook.current.outbox;

    await hook.rerender();

    expect(hook.current.outbox).toBe(first);
    expect(hook.current.queued.map((write) => write.label)).toEqual(["Card 7", "Card 8"]);
    // A card whose typed number went to another desk is kept, but is not waiting to send.
    expect(hook.current.waiting.map((write) => write.label)).toEqual(["Card 7"]);
    expect(hook.current.taken.map((write) => write.label)).toEqual(["Card 8"]);
  });

  it("sends a card's change with its own id, so that the server knows a repeat", async () => {
    stored(update(7));
    send.mockResolvedValue(card(7, 2));
    const { hook } = await station();
    await act(() => hook.current.outbox.flush());
    expect(send).toHaveBeenCalledWith("PATCH", "/api/cards/7", {
      revision: 1,
      status: "called",
      writeId: "update-7",
    });
  });

  it("records a card made here when it is saved at once", async () => {
    send.mockResolvedValue(card(12));
    const { hook } = await station();

    let result: unknown;
    await act(async () => {
      const { id: _id, ...write } = create("made-1", 12);
      result = await hook.current.submit(write);
    });

    expect(result).toEqual({ status: "sent", data: card(12) });
    expect(hook.current.madeHere).toEqual([{ clientId: "made-1", card: card(12) }]);
  });

  it("records only new cards saved at once as made here", async () => {
    send
      .mockResolvedValueOnce(card(3, 2))
      .mockResolvedValueOnce({ id: 1, weight: 4 })
      .mockRejectedValueOnce(new TypeError("offline"));
    const { hook } = await station();

    await act(async () => {
      const { id: _update, ...change } = update(3);
      await hook.current.submit(change);
      // Returned items carry a client id too, but they are not a card.
      await hook.current.submit({
        kind: "returned",
        method: "POST",
        url: "/api/shifts/1/returned-batches",
        body: { clientId: "returned-1", weight: 4 },
        label: "Returned batch (4 lb)",
      });
      const { id: _create, ...made } = create("made-2", 4);
      await hook.current.submit(made);
    });

    expect(hook.current.madeHere).toEqual([]);
    expect(hook.current.waiting.map((write) => write.label)).toEqual(["Card 4"]);
  });

  it("applies each waiting write once it is sent, and records the new cards", async () => {
    stored(create("made-3", 5), update(6), create(undefined, 7));
    send
      .mockResolvedValueOnce(card(5))
      .mockResolvedValueOnce(card(6, 2))
      .mockResolvedValueOnce(card(7));
    const { hook, applyCard } = await station();

    await act(() => hook.current.outbox.flush());

    expect(applyCard.mock.calls.map(([sent]) => sent.number)).toEqual([5, 6, 7]);
    // A write without a client id can't be matched to the person who saved it.
    expect(hook.current.madeHere).toEqual([{ clientId: "made-3", card: card(5) }]);
    expect(hook.current.queued).toEqual([]);
  });

  it("remembers only the last 50 cards made here", async () => {
    const writes = Array.from({ length: 51 }, (_, index) => create(`made-${index}`, index + 1));
    stored(...writes);
    for (const write of writes) send.mockResolvedValueOnce(card(write.body.number as number));
    const { hook } = await station();

    await act(() => hook.current.outbox.flush());

    expect(hook.current.madeHere).toHaveLength(50);
    expect(hook.current.madeHere[0]?.clientId).toBe("made-1");
    expect(hook.current.madeHere.at(-1)?.clientId).toBe("made-50");
  });

  it("shows a refused write until it is dismissed, and applies the card the server sent", async () => {
    stored(update(9), update(10));
    send
      .mockRejectedValueOnce(
        new ApiError(409, { error: "This card was deleted", card: card(9, 3) }),
      )
      .mockRejectedValueOnce(new ApiError(400, { error: "Bad request" }));
    const { hook, applyCard } = await station();

    await act(() => hook.current.outbox.flush());

    expect(applyCard).toHaveBeenCalledExactlyOnceWith(card(9, 3));
    expect(hook.current.rejections).toEqual([
      { id: "update-9", label: "Card 9", message: "This card was deleted" },
      { id: "update-10", label: "Card 10", message: "Bad request" },
    ]);

    await act(() => hook.current.dismiss("update-9"));

    expect(hook.current.rejections.map((rejection) => rejection.id)).toEqual(["update-10"]);
  });

  it("signs the station out when the server says the session has ended", async () => {
    stored(update(11));
    send.mockRejectedValueOnce(new ApiError(401, { error: "Signed out" }));
    const { hook, onSignedOut } = await station();

    await act(() => hook.current.outbox.flush());

    expect(onSignedOut).toHaveBeenCalledOnce();
    expect(hook.current.waiting.map((write) => write.label)).toEqual(["Card 11"]);
  });

  it("clears a sent write that a second window put back", async () => {
    stored(create("a", 1));
    const { hook } = await station();
    send.mockResolvedValue(card(1));
    await act(() => hook.current.outbox.flush());

    stored(create("a", 1));
    window.dispatchEvent(new Event("storage"));
    expect(localStorage.getItem("outbox:pat")).toBe("[]");
  });
});
