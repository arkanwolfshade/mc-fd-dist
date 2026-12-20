// @vitest-environment happy-dom
import { act } from "preact/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_FORM } from "./forms.js";
import type { SubmitResult } from "./outbox.js";
import { renderHook } from "./test-support.js";
import type { Card, Numbering, Submit } from "./types.js";
import { useCardForm } from "./useCardForm.js";

const FAMILY = { familySize: "4", method: "Walk", initials: "AB", seniorBox: true } as const;
const CARD = { id: 1, number: 12 } as Card;

const submit = vi.fn<Submit>();
const onSaved = vi.fn<(card: Card) => void>();
const onKeepInitials = vi.fn<(initials: string) => void>();
let numbering: Numbering;

// The form with a Family's details typed in.
async function filled() {
  const hook = await renderHook(() =>
    useCardForm({ shiftId: 3, submit, onSaved, keptInitials: "CD", onKeepInitials, numbering }),
  );
  expect(hook.current.form).toEqual({ ...EMPTY_FORM, initials: "CD" });
  await act(() => hook.current.change(FAMILY));
  return hook;
}

// A save the test answers when it chooses.
function slowSave() {
  let resolve: (result: SubmitResult) => void = () => {};
  let reject: (failure: Error) => void = () => {};
  const answer = new Promise<SubmitResult>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  submit.mockReturnValueOnce(answer);
  return { resolve, reject };
}

beforeEach(() => {
  submit.mockReset();
  submit.mockResolvedValue({ status: "sent", data: CARD });
  onSaved.mockReset();
  onKeepInitials.mockReset();
  numbering = { connected: true, madeHere: [], onRetake: () => {} };
});

describe("useCardForm", () => {
  it("clears at once on saving, keeping the operator's initials", async () => {
    const answer = slowSave();
    const hook = await filled();

    let saving: Promise<void> | undefined;
    await act(() => {
      saving = hook.current.save();
    });

    expect(hook.current.form).toEqual({ ...EMPTY_FORM, initials: "AB" });
    expect(onKeepInitials).toHaveBeenCalledExactlyOnceWith("AB");
    expect(onSaved).not.toHaveBeenCalled();
    expect(hook.current.saved).toBeNull();

    answer.resolve({ status: "sent", data: CARD });
    await act(() => saving);
    expect(onSaved).toHaveBeenCalledExactlyOnceWith(CARD);
    expect(hook.current.saved).toMatchObject({ familySize: 4, arrivalMethod: "Walk" });
  });

  it("sends nothing and keeps the details when something is missing", async () => {
    const hook = await filled();
    await act(() => hook.current.change({ method: null }));

    await act(() => hook.current.save());

    expect(submit).not.toHaveBeenCalled();
    expect(onKeepInitials).not.toHaveBeenCalled();
    expect(hook.current.error).toBe("Choose the Family's location or transport.");
    expect(hook.current.form.familySize).toBe("4");

    await act(() => hook.current.change({ method: "Walk" }));
    await act(() => hook.current.save());
    expect(hook.current.error).toBe("");
  });

  it("brings the details back when the save fails", async () => {
    const hook = await filled();
    await act(() => hook.current.save());
    submit.mockRejectedValueOnce(new Error("The shift is closed"));
    await act(() => hook.current.change(FAMILY));

    await act(() => hook.current.save());

    expect(hook.current.form).toEqual({ ...EMPTY_FORM, ...FAMILY });
    expect(hook.current.error).toBe(
      "New card (Family of 4, Walk) was not saved: The shift is closed",
    );
    // The card saved before is no longer confirmed, so it can't be taken for this one.
    expect(hook.current.saved).toBeNull();
  });

  it("leaves the next Family alone when the save fails after typing has begun", async () => {
    const answer = slowSave();
    const hook = await filled();
    let saving: Promise<void> | undefined;
    await act(() => {
      saving = hook.current.save();
    });
    await act(() => hook.current.change({ familySize: "7" }));

    answer.reject(new Error("The shift is closed"));
    await act(() => saving);

    expect(hook.current.form).toEqual({ ...EMPTY_FORM, initials: "AB", familySize: "7" });
    expect(hook.current.error).toContain("was not saved");
  });

  it("shows a waiting card's number once the server gives one", async () => {
    submit.mockResolvedValueOnce({ status: "queued" });
    const hook = await filled();
    await act(() => hook.current.save());

    expect(onSaved).not.toHaveBeenCalled();
    expect(hook.current.saved?.number).toBeNull();

    const clientId = submit.mock.calls[0]?.[0].body["clientId"] as string;
    const other = { clientId: "another-card", card: { ...CARD, number: 11 } };
    numbering = { ...numbering, madeHere: [other, { clientId, card: CARD }] };
    await hook.rerender();

    expect(hook.current.saved?.number).toBe(12);
  });

  it("shows the number typed offline, until the server's answer replaces it", async () => {
    submit.mockResolvedValueOnce({ status: "queued" });
    numbering = { ...numbering, connected: false };
    const hook = await filled();
    await act(() => hook.current.change({ number: "40" }));
    await act(() => hook.current.save());
    expect(hook.current.saved?.number).toBe(40);

    const clientId = submit.mock.calls[0]?.[0].body["clientId"] as string;
    numbering = { ...numbering, madeHere: [{ clientId, card: CARD }] };
    await hook.rerender();

    expect(hook.current.saved?.number).toBe(12);
  });
});
