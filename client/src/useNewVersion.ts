import { useEffect, useRef, useState } from "preact/hooks";
import { loadServerBuild } from "./About.js";
import { CONNECTED } from "./api.js";
import { aboutVersion, SCREEN_COMMIT } from "./version.js";
import type { ServerBuild } from "./version.js";

const CHECK_INTERVAL_MS = 10 * 1000;

// Long enough to read the number of a card just saved, which a reload takes off the screen.
const QUIET_MS = 60 * 1000;

const SIGNS_OF_USE = ["pointerdown", "keydown", "wheel"];

// Where a tab keeps the version it last reloaded for.
const TRIED_KEY = "reloaded-for";

// shortcut: a choice made with a button, such as Walk, does not count, so after a quiet minute it
// has to be made again. Count those too if it ever matters.
function somethingTyped(): boolean {
  const boxes = document.querySelectorAll<HTMLInputElement>("input:not([type=radio])");
  return [...boxes].some(({ value }) => value !== "");
}

// Loads the server's version of the app without being asked, once nobody is using the page. Entries
// waiting to send survive a reload. What is being typed does not, and nor does a message that the
// volunteer has yet to read. See ADR 0061.
export function useNewVersion(unread: boolean) {
  const [server, setServer] = useState<ServerBuild | null>(null);
  const { outdated } = aboutVersion(SCREEN_COMMIT, server);
  const version = server?.commit ?? "";

  // A deployment restarts the server, so every page left open connects again after one.
  useEffect(() => {
    const ask = () => void loadServerBuild().then((build) => build && setServer(build));
    window.addEventListener(CONNECTED, ask);
    return () => window.removeEventListener(CONNECTED, ask);
  }, []);

  const lastUsed = useRef(0);
  useEffect(() => {
    const used = () => {
      lastUsed.current = Date.now();
    };
    for (const sign of SIGNS_OF_USE) document.addEventListener(sign, used, true);
    return () => {
      for (const sign of SIGNS_OF_USE) document.removeEventListener(sign, used, true);
    };
  }, []);

  useEffect(() => {
    // Once for each version: a page that came back still old would otherwise reload for ever.
    if (!outdated || unread || sessionStorage.getItem(TRIED_KEY) === version) return undefined;
    const timer = setInterval(reloadWhenFree, CHECK_INTERVAL_MS);
    function reloadWhenFree() {
      if (Date.now() - lastUsed.current < QUIET_MS || somethingTyped()) return;
      clearInterval(timer);
      sessionStorage.setItem(TRIED_KEY, version);
      location.reload();
    }
    reloadWhenFree();
    return () => clearInterval(timer);
  }, [outdated, unread, version]);

  return { server, outdated };
}
