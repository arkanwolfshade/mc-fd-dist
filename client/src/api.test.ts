import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, CONNECTED, NetworkError, api, connectLive, errorText } from "./api.js";

function respondWith(response: Response) {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(response));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("api", () => {
  it("returns the parsed body of a successful response", async () => {
    respondWith(Response.json({ id: 7 }));
    expect(await api("GET", "/api/cards/7")).toEqual({ id: 7 });
  });

  it("returns undefined for 204", async () => {
    respondWith(new Response(null, { status: 204 }));
    expect(await api("DELETE", "/api/cards/7")).toBeUndefined();
  });

  it("sends a JSON body with its content type", async () => {
    const fetchStub = vi.fn<typeof fetch>().mockResolvedValue(Response.json({}));
    vi.stubGlobal("fetch", fetchStub);
    await api("POST", "/api/shifts", { date: "2026-11-12" });
    expect(fetchStub).toHaveBeenCalledWith("/api/shifts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ date: "2026-11-12" }),
      signal: expect.any(AbortSignal) as AbortSignal,
    });
  });

  it("throws an ApiError carrying the status and JSON body of a failed response", async () => {
    respondWith(Response.json({ error: "Outdated", card: { id: 7 } }, { status: 409 }));
    const failure = await api("PATCH", "/api/cards/7", {}).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).toMatchObject({ status: 409, message: "Outdated", body: { card: { id: 7 } } });
  });

  it("throws an ApiError, not a SyntaxError, when a failed response is not JSON", async () => {
    respondWith(new Response("<html>Bad Gateway</html>", { status: 502 }));
    const failure = await api("GET", "/api/shifts").catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).toMatchObject({ status: 502, message: "Request failed (502)" });
  });

  it("throws an ApiError when a failed response is JSON null", async () => {
    respondWith(Response.json(null, { status: 500 }));
    const failure = await api("GET", "/api/shifts").catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).toMatchObject({ status: 500 });
  });

  it("throws a NetworkError when the request cannot be made", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    await expect(api("GET", "/api/shifts")).rejects.toBeInstanceOf(NetworkError);
  });
});

describe("a request that gets no answer", () => {
  it("is given up after ten seconds, as if the connection had failed", async () => {
    const giveUp = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(giveUp.signal);
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => reject(new Error("timed out")));
          }),
      ),
    );
    const failure = api("GET", "/api/shifts").catch((error: unknown) => error);
    giveUp.abort();
    expect(await failure).toBeInstanceOf(NetworkError);
    expect(timeout).toHaveBeenCalledWith(10_000);
    timeout.mockRestore();
  });
});

describe("errorText", () => {
  it("uses the message of an error", () => {
    expect(errorText(new Error("That card number is already in use"), "Could not save")).toBe(
      "That card number is already in use",
    );
  });

  it("uses the fallback for anything that is not an error", () => {
    expect(errorText("boom", "Could not save")).toBe("Could not save");
    expect(errorText(undefined, "Could not save")).toBe("Could not save");
  });
});

describe("connectLive", () => {
  function start() {
    vi.useFakeTimers();
    const sockets: EventTarget[] = [];
    class FakeSocket extends EventTarget {
      constructor() {
        super();
        sockets.push(this);
      }
      close() {}
    }
    vi.stubGlobal("WebSocket", FakeSocket);
    vi.stubGlobal("location", { protocol: "https:", host: "shifts.example" });
    const heard = vi.fn<() => void>();
    vi.stubGlobal("window", new EventTarget());
    window.addEventListener(CONNECTED, heard);
    const onClose = vi.fn<() => void>();
    const stop = connectLive({ onOpen: () => {}, onClose, onMessage: () => {} });
    const latest = (event: string) => sockets.at(-1)!.dispatchEvent(new Event(event));
    return { sockets, latest, heard, onClose, stop };
  }

  it("reconnects at once when a working connection drops", () => {
    const { sockets, latest, onClose } = start();
    latest("open");
    vi.advanceTimersByTime(60 * 1000);
    latest("close");
    vi.advanceTimersByTime(0);

    expect(onClose).toHaveBeenCalledOnce();
    expect(sockets).toHaveLength(2);
  });

  it("tells the page about every connection, the first and each one after a drop", () => {
    const { latest, heard } = start();
    expect(heard).not.toHaveBeenCalled();
    latest("open");
    expect(heard).toHaveBeenCalledOnce();

    vi.advanceTimersByTime(60 * 1000);
    latest("close");
    vi.advanceTimersByTime(0);
    latest("open");
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("waits two seconds after a connection that failed or closed straight away", () => {
    const { sockets, latest } = start();
    latest("close");
    vi.advanceTimersByTime(1999);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(2);

    latest("open");
    latest("close");
    vi.advanceTimersByTime(1999);
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(3);
  });

  it("stays closed once stopped", () => {
    const { sockets, latest, onClose, stop } = start();
    latest("open");
    stop();
    latest("close");
    vi.advanceTimersByTime(5000);

    expect(onClose).not.toHaveBeenCalled();
    expect(sockets).toHaveLength(1);
  });
});
