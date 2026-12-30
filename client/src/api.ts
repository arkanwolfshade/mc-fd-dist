export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: { error?: string; card?: unknown; message?: string; reason?: string },
  ) {
    super(body.error ?? body.message ?? `Request failed (${status})`);
  }
}

export class NetworkError extends Error {
  constructor() {
    super("This needs a connection. Please try again when it returns.");
  }
}

// What to tell a volunteer about a failure: its own message, or `fallback` for anything
// that is not an Error.
export function errorText(failure: unknown, fallback: string): string {
  return failure instanceof Error ? failure.message : fallback;
}

// A stalled connection never says that it failed, so a request with no answer is given up after
// this long. It is then handled as a lost connection.
const REQUEST_TIMEOUT_MS = 10 * 1000;

export async function api<T>(method: string, url: string, body?: object): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      ...(body
        ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }
        : {}),
    });
  } catch {
    throw new NetworkError();
  }
  if (response.status === 204) {
    return undefined as T;
  }
  if (!response.ok) {
    // A proxy's error page is not JSON; callers still need the status to decide what to do.
    const errorBody = await response.json().catch(() => null);
    throw new ApiError(response.status, errorBody ?? {});
  }
  return (await response.json()) as T;
}

const RECONNECT_DELAY_MS = 2000;

// Sent to the window each time a live connection opens, for what is not about the shift.
export const CONNECTED = "live-connected";

// Reconnects until stopped: at once when a working connection drops, and after a wait when one
// failed or closed straight away, so that a server in trouble is not flooded. The caller reloads
// the shift on each connect, because updates sent while disconnected are not replayed.
export function connectLive(handlers: {
  path?: string;
  onOpen: () => void;
  onClose: () => void;
  onMessage: (message: unknown) => void;
}): () => void {
  const { path = "/api/live" } = handlers;
  let stopped = false;
  let socket: WebSocket;

  function connect() {
    let openedAt = Infinity;
    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    socket = new WebSocket(`${protocol}//${location.host}${path}`);
    socket.addEventListener("open", () => {
      openedAt = Date.now();
      handlers.onOpen();
      window.dispatchEvent(new Event(CONNECTED));
    });
    socket.addEventListener("message", (event) => handlers.onMessage(JSON.parse(event.data)));
    socket.addEventListener("close", () => {
      if (!stopped) {
        handlers.onClose();
        const worked = Date.now() - openedAt >= RECONNECT_DELAY_MS;
        setTimeout(connect, worked ? 0 : RECONNECT_DELAY_MS);
      }
    });
  }

  connect();
  return () => {
    stopped = true;
    socket.close();
  };
}
