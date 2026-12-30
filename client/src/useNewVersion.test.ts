// @vitest-environment happy-dom
import { act } from "preact/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadServerBuild } from "./About.js";
import { CONNECTED } from "./api.js";
import { renderHook } from "./test-support.js";
import { useNewVersion } from "./useNewVersion.js";
import type { ServerBuild } from "./version.js";

vi.mock("./About.js", () => ({ loadServerBuild: vi.fn<() => Promise<ServerBuild | null>>() }));
vi.mock("./version.js", async (original) => ({
  ...(await original<typeof import("./version.js")>()),
  SCREEN_COMMIT: "old",
}));
const serverSays = vi.mocked(loadServerBuild);

const reload = vi.fn<() => void>();
let unmount = async () => {};
let unread: boolean;

const wait = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

// What a page hears when it starts, wakes up, or finds the server again after a deployment.
async function connect() {
  window.dispatchEvent(new Event(CONNECTED));
  await wait(0);
}

async function openPage() {
  const hook = await renderHook(() => useNewVersion(unread));
  unmount = hook.unmount;
  await connect();
  return hook;
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 30, 13, 0) });
  vi.spyOn(window.location, "reload").mockImplementation(reload);
  reload.mockReset();
  serverSays.mockResolvedValue({ commit: "new" });
  sessionStorage.clear();
  document.body.innerHTML = "";
  unread = false;
});

afterEach(async () => {
  await unmount();
  vi.useRealTimers();
});

describe("useNewVersion", () => {
  it("loads the new version at once when nobody is using the page", async () => {
    await openPage();
    expect(reload).toHaveBeenCalledOnce();
  });

  it("stays as it is on the server's own version, or when the server does not say", async () => {
    serverSays.mockResolvedValueOnce({ commit: "old" });
    const hook = await openPage();
    serverSays.mockResolvedValueOnce(null);
    await connect();
    await wait(10 * 60_000);

    expect(hook.current.outdated).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it("says that the page is out of date, and waits, while something is typed", async () => {
    document.body.innerHTML = '<input type="number" /><input type="radio" value="admin" />';
    const box = document.querySelector("input") as HTMLInputElement;
    box.value = "4";
    const hook = await openPage();
    await wait(10 * 60_000);
    expect(hook.current.outdated).toBe(true);
    expect(reload).not.toHaveBeenCalled();

    box.value = "";
    await wait(10_000);
    expect(reload).toHaveBeenCalledOnce();
  });

  it.each(["pointerdown", "keydown", "wheel"])(
    "waits for a quiet minute after a %s",
    async (use) => {
      unread = true;
      const hook = await openPage();
      document.body.dispatchEvent(new Event(use, { bubbles: true }));
      unread = false;
      await hook.rerender();
      await wait(50_000);
      expect(reload).not.toHaveBeenCalled();

      await wait(10_000);
      expect(reload).toHaveBeenCalledOnce();
    },
  );

  it("waits until the volunteer has dismissed what could not be saved", async () => {
    unread = true;
    const hook = await openPage();
    await wait(10 * 60_000);
    expect(reload).not.toHaveBeenCalled();

    unread = false;
    await hook.rerender();
    expect(reload).toHaveBeenCalledOnce();
  });

  it("tries once for each version, so a page that comes back old does not reload for ever", async () => {
    await openPage();
    await wait(10 * 60_000);
    await unmount();
    const hook = await openPage();
    await wait(10 * 60_000);
    expect(hook.current.outdated).toBe(true);
    expect(reload).toHaveBeenCalledOnce();

    serverSays.mockResolvedValue({ commit: "newer" });
    await connect();
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
