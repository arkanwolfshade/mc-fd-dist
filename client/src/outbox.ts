import { ApiError } from "./api.js";

export type WriteKind = "card-create" | "card-update" | "returned";

export interface QueuedWrite {
  id: string;
  kind: WriteKind;
  method: "POST" | "PATCH";
  url: string;
  body: Record<string, unknown>;
  label: string;
  cardId?: number;
  // A new card whose typed number another desk was given first. It is kept for its details and
  // not sent again until the volunteer asks for a new number. See ADR 0049.
  taken?: boolean;
}

export type SubmitResult = { status: "sent"; data: unknown } | { status: "queued" };

export interface OutboxOptions {
  storage: Pick<Storage, "getItem" | "setItem">;
  key: string;
  send: (write: QueuedWrite) => Promise<unknown>;
  onSent: (write: QueuedWrite, data: unknown) => void;
  onRejected: (write: QueuedWrite, error: ApiError) => void;
  onSessionEnded: () => void;
}

type Outcome = "retry-later" | "session-ended" | "rejected";

// Also decides how a failed shift load is handled, so a station and its outbox agree on
// which failures mean "the server can't be reached right now".
export function classify(error: unknown): Outcome {
  if (!(error instanceof ApiError)) return "retry-later";
  if (error.status === 401) return "session-ended";
  if (error.status >= 500 || error.status === 429 || error.status === 408) return "retry-later";
  return "rejected";
}

// Whether `error` says the number typed for a new card went to another card first.
function isNumberTaken(write: QueuedWrite, error: unknown): boolean {
  return (
    write.kind === "card-create" &&
    write.body.number !== undefined &&
    error instanceof ApiError &&
    error.status === 409 &&
    error.body.reason === "number-taken"
  );
}

// Holds writes on the device during a dropout and sends them in order afterward.
// Creating records is safe to retry because the server recognizes a repeated clientId.
// See ADR 0014.
export class Outbox {
  items: QueuedWrite[];
  // Being sent for the first time. Kept on the device too, so that a reload before the answer
  // sends them again, but not shown as waiting, because nothing is wrong yet.
  private sending: QueuedWrite[] = [];
  // The ID of every write this window has made, or found on the device. Any other in the stored
  // queue came from a second window of the same login, so it is not this one's to drop.
  private readonly mine: Set<string>;
  // The answer each of those will get, by what it saves.
  private answers = new Map<string, Promise<SubmitResult>>();
  private flushing: Promise<void> | null = null;
  private listeners: ((items: QueuedWrite[]) => void)[] = [];

  constructor(private readonly options: OutboxOptions) {
    this.items = this.load();
    this.mine = new Set(this.items.map((item) => item.id));
  }

  subscribe(listener: (items: QueuedWrite[]) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((other) => other !== listener);
    };
  }

  // A button pressed again before the answer saves the same thing, so it gets the same answer. The
  // server would refuse the second save as if another station had made the first.
  submit(write: Omit<QueuedWrite, "id">): Promise<SubmitResult> {
    const key = JSON.stringify([write.url, write.body]);
    const answer =
      this.answers.get(key) ?? this.trySending(write).finally(() => this.answers.delete(key));
    this.answers.set(key, answer);
    return answer;
  }

  private async trySending(write: Omit<QueuedWrite, "id">): Promise<SubmitResult> {
    const item: QueuedWrite = { id: crypto.randomUUID(), ...write };
    this.mine.add(item.id);
    if (this.items.some((queued) => !queued.taken) || this.flushing) {
      this.enqueue(item);
      return { status: "queued" };
    }

    this.sending.push(item);
    this.save();
    try {
      const data = await this.options.send(item);
      this.settle(item);
      return { status: "sent", data };
    } catch (error) {
      this.settle(item);
      const outcome = classify(error);
      if (outcome === "rejected") throw error;
      this.enqueue(item);
      if (outcome === "session-ended") this.options.onSessionEnded();
      return { status: "queued" };
    }
  }

  flush(): Promise<void> {
    this.flushing ??= this.run().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  private async run(): Promise<void> {
    let next = this.items.find((item) => !item.taken);
    while (next) {
      try {
        // One at a time on purpose: writes must reach the server in the order they were made.
        // oxlint-disable-next-line no-await-in-loop
        const data = await this.options.send(next);
        this.remove(next);
        this.rebaseLaterChanges(next, data);
        this.options.onSent(next, data);
      } catch (error) {
        const outcome = classify(error);
        if (outcome === "retry-later") return;
        if (outcome === "session-ended") {
          this.options.onSessionEnded();
          return;
        }
        if (isNumberTaken(next, error)) {
          this.hold(next);
        } else {
          this.remove(next);
          this.options.onRejected(next, error as ApiError);
        }
      }
      next = this.items.find((item) => !item.taken);
    }
  }

  // Another window that saves in the moment before it learns of this one's change puts back a write
  // that is finished here, and a reload would send it again. The caller runs this on each change
  // the other window makes. It only removes, so that two windows cannot undo each other forever.
  dropFinished(): void {
    const unfinished = new Set([...this.items, ...this.sending].map((item) => item.id));
    if (this.load().some((item) => this.mine.has(item.id) && !unfinished.has(item.id))) this.save();
  }

  // Gives a held card up its typed number, so the server gives it the next one. The caller
  // flushes afterward.
  retakeNumber(id: string): void {
    this.items = this.items.map((item) => {
      if (item.id !== id || !item.taken) return item;
      const { number: _typed, ...body } = item.body;
      const { taken: _held, ...rest } = item;
      return { ...rest, body, label: item.label.replace(/^Card \d+/, "New card") };
    });
    this.changed();
  }

  private hold(item: QueuedWrite): void {
    this.items = this.items.map((other) =>
      other.id === item.id ? { ...other, taken: true } : other,
    );
    this.changed();
  }

  // Later changes to the same card were queued against a revision this one replaced.
  private rebaseLaterChanges(sent: QueuedWrite, data: unknown): void {
    const revision = (data as { revision?: unknown } | null)?.revision;
    if (sent.cardId === undefined || typeof revision !== "number") return;

    this.items = this.items.map((item) =>
      item.cardId === sent.cardId ? { ...item, body: { ...item.body, revision } } : item,
    );
    this.save();
  }

  private settle(item: QueuedWrite): void {
    this.sending = this.sending.filter((other) => other !== item);
    this.save();
  }

  private enqueue(item: QueuedWrite): void {
    this.items = [...this.items, item];
    this.changed();
  }

  private remove(item: QueuedWrite): void {
    this.items = this.items.filter((other) => other.id !== item.id);
    this.changed();
  }

  private changed(): void {
    this.save();
    for (const listener of this.listeners) {
      listener(this.items);
    }
  }

  private save(): void {
    const others = this.load().filter((item) => !this.mine.has(item.id));
    this.options.storage.setItem(
      this.options.key,
      JSON.stringify([...others, ...this.items, ...this.sending]),
    );
  }

  private load(): QueuedWrite[] {
    const stored = this.options.storage.getItem(this.options.key);
    if (!stored) return [];
    try {
      const parsed: unknown = JSON.parse(stored);
      return Array.isArray(parsed) ? (parsed as QueuedWrite[]) : [];
    } catch {
      return [];
    }
  }
}
