import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api.js";
import { Outbox } from "./outbox.js";
import type { QueuedWrite } from "./outbox.js";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

function write(overrides: Partial<QueuedWrite> = {}): Omit<QueuedWrite, "id"> {
  return {
    kind: "returned",
    method: "POST",
    url: "/api/shifts/1/returned-batches",
    body: { clientId: "a", weight: 1 },
    label: "Returned batch",
    ...overrides,
  };
}

const NETWORK_DOWN = new Error("Failed to fetch");

describe("Outbox", () => {
  let storage: ReturnType<typeof memoryStorage>;
  let sent: QueuedWrite[];
  let respond: (write: QueuedWrite) => Promise<unknown>;
  let rejected: { label: string; error: ApiError }[];
  let sessionEnded: number;

  function outbox() {
    return new Outbox({
      storage,
      key: "outbox:test",
      send: (item) => {
        sent.push(item);
        return respond(item);
      },
      onRejected: (item, error) => rejected.push({ label: item.label, error }),
      onSent: () => {},
      onSessionEnded: () => {
        sessionEnded += 1;
      },
    });
  }

  beforeEach(() => {
    storage = memoryStorage();
    sent = [];
    respond = async () => ({ ok: true });
    rejected = [];
    sessionEnded = 0;
  });

  describe("submit", () => {
    it("sends straight away when online and returns the response", async () => {
      const box = outbox();
      await expect(box.submit(write())).resolves.toEqual({ status: "sent", data: { ok: true } });
      expect(box.items).toEqual([]);
    });

    it("queues the write when the network is down", async () => {
      respond = () => Promise.reject(NETWORK_DOWN);
      const box = outbox();
      await expect(box.submit(write())).resolves.toEqual({ status: "queued" });
      expect(box.items).toHaveLength(1);
    });

    it.each([500, 503, 429])("queues the write on a temporary %i error", async (status) => {
      respond = () => Promise.reject(new ApiError(status, {}));
      const box = outbox();
      await expect(box.submit(write())).resolves.toEqual({ status: "queued" });
    });

    it("throws a rejection so the person can correct it right away", async () => {
      respond = () => Promise.reject(new ApiError(409, { error: "Number in use" }));
      const box = outbox();
      await expect(box.submit(write())).rejects.toThrow("Number in use");
      expect(box.items).toEqual([]);
    });

    it("keeps the write and reports it when the session has ended", async () => {
      respond = () => Promise.reject(new ApiError(401, {}));
      const box = outbox();
      await expect(box.submit(write())).resolves.toEqual({ status: "queued" });
      expect(box.items).toHaveLength(1);
      expect(sessionEnded).toBe(1);
    });

    it("sends a change once when it is pressed again before the answer", async () => {
      let answer: (value: unknown) => void = () => {};
      respond = () => new Promise((resolve) => (answer = resolve));
      const change = write({ kind: "card-update", body: { revision: 3, status: "called" } });
      const box = outbox();
      const presses = [box.submit(change), box.submit(change)];
      answer({ revision: 4 });

      const result = { status: "sent", data: { revision: 4 } };
      await expect(Promise.all(presses)).resolves.toEqual([result, result]);
      expect(sent).toHaveLength(1);
    });

    it("sends a change again once the first try has been answered", async () => {
      respond = () => Promise.reject(new ApiError(409, {}));
      const box = outbox();
      await expect(box.submit(write())).rejects.toBeInstanceOf(ApiError);
      respond = async () => ({ ok: true });
      await expect(box.submit(write())).resolves.toMatchObject({ status: "sent" });
      expect(sent).toHaveLength(2);
    });

    it("queues behind earlier writes so that order is kept", async () => {
      respond = () => Promise.reject(NETWORK_DOWN);
      const box = outbox();
      await box.submit(write({ label: "first" }));
      respond = async () => ({ ok: true });
      await expect(box.submit(write({ label: "second" }))).resolves.toEqual({ status: "queued" });
      expect(box.items.map((item) => item.label)).toEqual(["first", "second"]);
    });
  });

  describe("persistence", () => {
    it("keeps queued writes across a reload", async () => {
      respond = () => Promise.reject(NETWORK_DOWN);
      await outbox().submit(write({ label: "kept" }));
      expect(outbox().items.map((item) => item.label)).toEqual(["kept"]);
    });

    it("keeps a write that is still being sent, in case the page is reloaded", async () => {
      let answer: (value: unknown) => void = () => {};
      respond = () => new Promise((resolve) => (answer = resolve));
      const box = outbox();
      const saving = box.submit(write({ label: "being sent" }));
      expect(outbox().items.map((item) => item.label)).toEqual(["being sent"]);
      // Nothing is wrong yet, so it is not shown as waiting.
      expect(box.items).toEqual([]);

      answer({ ok: true });
      await saving;
      expect(outbox().items).toEqual([]);
    });

    it("forgets a write that was refused while being sent", async () => {
      respond = () => Promise.reject(new ApiError(409, {}));
      await expect(outbox().submit(write())).rejects.toBeInstanceOf(ApiError);
      expect(outbox().items).toEqual([]);
    });

    it("forgets a write once it has been sent", async () => {
      respond = () => Promise.reject(NETWORK_DOWN);
      const box = outbox();
      await box.submit(write());
      respond = async () => ({ ok: true });
      await box.flush();
      expect(outbox().items).toEqual([]);
    });

    // Two windows signed in as the same station share one stored queue.
    describe("with a second window open", () => {
      const storedLabels = () => outbox().items.map((item) => item.label);

      it("keeps what the other window is waiting to send", async () => {
        respond = () => Promise.reject(NETWORK_DOWN);
        const [one, two] = [outbox(), outbox()];
        await one.submit(write({ label: "one" }));
        await two.submit(write({ label: "two" }));
        expect(storedLabels()).toEqual(["one", "two"]);
      });

      it("keeps it when this window's own save goes straight through", async () => {
        respond = () => Promise.reject(NETWORK_DOWN);
        const [one, two] = [outbox(), outbox()];
        await one.submit(write({ label: "one" }));
        respond = async () => ({ ok: true });
        await two.submit(write({ label: "two" }));
        expect(storedLabels()).toEqual(["one"]);
      });

      it("forgets a write that it found on the device and sent", async () => {
        respond = () => Promise.reject(NETWORK_DOWN);
        const [one, two] = [outbox(), outbox()];
        await one.submit(write({ label: "one" }));
        await two.submit(write({ label: "two" }));
        const reopened = outbox();
        respond = async () => ({ ok: true });
        await reopened.flush();
        expect(storedLabels()).toEqual([]);
      });

      // The browser passes a stored change to the other window a moment late, so a window that saves
      // in that moment puts back what this one has just finished with.
      it("removes a sent write that the other window put back", async () => {
        respond = () => Promise.reject(NETWORK_DOWN);
        const [one, two] = [outbox(), outbox()];
        await one.submit(write({ label: "one" }));
        await two.submit(write({ label: "two" }));
        const before = storage.getItem("outbox:test") ?? "";
        respond = async () => ({ ok: true });
        await one.flush();
        storage.setItem("outbox:test", before);
        one.dropFinished();
        expect(storedLabels()).toEqual(["two"]);
      });

      it("leaves the stored queue alone when there is nothing of its own to remove", async () => {
        respond = () => Promise.reject(NETWORK_DOWN);
        const [one, two] = [outbox(), outbox()];
        await one.submit(write({ label: "one" }));
        await two.submit(write({ label: "two" }));
        const save = vi.spyOn(storage, "setItem");
        one.dropFinished();
        expect(save).not.toHaveBeenCalled();
      });
    });

    it("starts empty if the stored queue is unreadable", () => {
      storage.setItem("outbox:test", "not json");
      expect(outbox().items).toEqual([]);
    });
  });

  describe("flush", () => {
    async function queued(...labels: string[]) {
      respond = () => Promise.reject(NETWORK_DOWN);
      const box = outbox();
      for (const label of labels) {
        await box.submit(write({ label }));
      }
      sent = [];
      return box;
    }

    it("sends queued writes in the order they were made", async () => {
      const box = await queued("first", "second", "third");
      respond = async () => ({ ok: true });
      await box.flush();
      expect(sent.map((item) => item.label)).toEqual(["first", "second", "third"]);
      expect(box.items).toEqual([]);
    });

    it("stops when the network fails again, keeping what is left", async () => {
      const box = await queued("first", "second", "third");
      respond = (item) =>
        item.label === "second" ? Promise.reject(NETWORK_DOWN) : Promise.resolve({ ok: true });
      await box.flush();
      expect(box.items.map((item) => item.label)).toEqual(["second", "third"]);
    });

    it("reports a rejected write, drops it and carries on", async () => {
      const box = await queued("first", "second");
      respond = (item) =>
        item.label === "first"
          ? Promise.reject(new ApiError(409, { error: "Number in use" }))
          : Promise.resolve({ ok: true });
      await box.flush();
      expect(rejected.map((entry) => entry.label)).toEqual(["first"]);
      expect(box.items).toEqual([]);
      expect(sent.map((item) => item.label)).toEqual(["first", "second"]);
    });

    describe("a card whose typed number was taken", () => {
      const TAKEN = new ApiError(409, {
        error: "That card number is already in use",
        reason: "number-taken",
      });
      const create = (label: string, number?: number) =>
        write({
          kind: "card-create",
          url: "/api/shifts/1/cards",
          body: { clientId: label, familySize: 3, ...(number ? { number } : {}) },
          label,
        });

      async function offlineWith(...writes: Omit<QueuedWrite, "id">[]) {
        respond = () => Promise.reject(NETWORK_DOWN);
        const box = outbox();
        for (const item of writes) {
          await box.submit(item);
        }
        sent = [];
        return box;
      }

      it("is kept and marked, not dropped, so the Family's details are not lost", async () => {
        const box = await offlineWith(create("typed", 14));
        respond = () => Promise.reject(TAKEN);
        await box.flush();
        expect(rejected).toEqual([]);
        expect(box.items).toHaveLength(1);
        expect(box.items[0]).toMatchObject({ label: "typed", taken: true });
      });

      it("does not hold up the writes behind it", async () => {
        const box = await offlineWith(create("typed", 14), create("after"));
        respond = (item) =>
          item.label === "typed" ? Promise.reject(TAKEN) : Promise.resolve({ ok: true });
        await box.flush();
        expect(sent.map((item) => item.label)).toEqual(["typed", "after"]);
        expect(box.items.map((item) => item.label)).toEqual(["typed"]);
      });

      it("is not sent again by a later flush", async () => {
        const box = await offlineWith(create("typed", 14));
        respond = () => Promise.reject(TAKEN);
        await box.flush();
        sent = [];
        await box.flush();
        expect(sent).toEqual([]);
      });

      it("does not make new writes queue behind it", async () => {
        const box = await offlineWith(create("typed", 14));
        respond = () => Promise.reject(TAKEN);
        await box.flush();
        respond = async () => ({ ok: true });
        await expect(box.submit(write({ label: "new" }))).resolves.toMatchObject({
          status: "sent",
        });
      });

      it("is sent again without its number after retakeNumber", async () => {
        const box = await offlineWith(create("typed", 14));
        respond = () => Promise.reject(TAKEN);
        await box.flush();
        sent = [];
        respond = async () => ({ number: 20 });
        const [held] = box.items;
        box.retakeNumber(held?.id ?? "");
        await box.flush();

        expect(sent).toHaveLength(1);
        expect(sent[0]?.body).not.toHaveProperty("number");
        expect(sent[0]?.body.clientId).toBe("typed");
        expect(box.items).toEqual([]);
      });

      it("stays held across a reload", async () => {
        const box = await offlineWith(create("typed", 14));
        respond = () => Promise.reject(TAKEN);
        await box.flush();
        expect(outbox().items[0]).toMatchObject({ taken: true });
      });

      it("still drops any other refusal, and a refusal that names no taken number", async () => {
        const box = await offlineWith(create("closed", 14), create("other"));
        respond = (item) =>
          Promise.reject(
            item.label === "closed" ? new ApiError(409, { error: "This shift is closed" }) : TAKEN,
          );
        await box.flush();
        expect(rejected.map((entry) => entry.label)).toEqual(["closed", "other"]);
        expect(box.items).toEqual([]);
      });
    });

    it("stops and keeps everything if the session has ended", async () => {
      const box = await queued("first", "second");
      respond = () => Promise.reject(new ApiError(401, {}));
      await box.flush();
      expect(box.items).toHaveLength(2);
      expect(sessionEnded).toBe(1);
    });

    it("does not send anything twice when flushed twice at once", async () => {
      const box = await queued("only");
      respond = async () => ({ ok: true });
      await Promise.all([box.flush(), box.flush()]);
      expect(sent).toHaveLength(1);
    });

    it("sends a later change to a card using the revision from the earlier one", async () => {
      respond = () => Promise.reject(NETWORK_DOWN);
      const box = outbox();
      const change = (status: string) =>
        write({
          kind: "card-update",
          method: "PATCH",
          url: "/api/cards/5",
          cardId: 5,
          body: { revision: 3, status },
        });
      await box.submit(change("confirmed"));
      await box.submit(change("distributed"));
      await box.submit(
        write({
          kind: "card-update",
          method: "PATCH",
          url: "/api/cards/6",
          cardId: 6,
          body: { revision: 3, status: "confirmed" },
        }),
      );
      sent = [];

      respond = async (item) => ({ id: item.cardId, revision: (item.body.revision as number) + 1 });
      await box.flush();

      expect(sent.map((item) => [item.cardId, item.body.revision])).toEqual([
        [5, 3],
        [5, 4],
        [6, 3],
      ]);
    });

    it("notifies listeners when the queue changes", async () => {
      const seen: number[] = [];
      respond = () => Promise.reject(NETWORK_DOWN);
      const box = outbox();
      box.subscribe((items) => seen.push(items.length));
      await box.submit(write());
      respond = async () => ({ ok: true });
      await box.flush();
      expect(seen).toEqual([1, 0]);
    });
  });
});
