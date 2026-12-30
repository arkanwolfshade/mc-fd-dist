import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { ApiError, api } from "./api.js";
import { Display } from "./Display.js";
import type { Identity } from "./types.js";
import { Login } from "./Login.js";
import { savedColorBlind, savedScheme, showColorBlind, showScheme } from "./scheme.js";
import { Station } from "./Station.js";
import { WALL_SEARCH } from "./StationChrome.js";
// Bundled with the app, so it works offline and within the content security policy.
import "@fontsource/atkinson-hyperlegible-next/400.css";
import "@fontsource/atkinson-hyperlegible-next/600.css";
import "@fontsource/atkinson-hyperlegible-next/700.css";
import "@fontsource/atkinson-hyperlegible-mono/700.css";
import "./styles.css";

const IDENTITY_KEY = "identity";

// Before the first render, so that a device set to Dark does not open in light colors.
showScheme(savedScheme());
showColorBlind(savedColorBlind());

// Only the username and role are kept, so that a reload during an outage can still
// show the station. The session itself stays in its protected cookie.
function cachedIdentity(): Identity | null {
  try {
    return JSON.parse(localStorage.getItem(IDENTITY_KEY) ?? "null") as Identity | null;
  } catch {
    return null;
  }
}

// The wall an admin opened: its tab closes, and a tab opened by its address, which a page may not
// close, goes to the admin's screens.
function closeWall() {
  window.close();
  location.replace("/");
}

function App() {
  const [identity, setIdentity] = useState<Identity | null | undefined>(undefined);

  function signedIn(account: Identity) {
    localStorage.setItem(IDENTITY_KEY, JSON.stringify(account));
    setIdentity(account);
  }

  function signedOut() {
    localStorage.removeItem(IDENTITY_KEY);
    setIdentity(null);
  }

  useEffect(() => {
    api<Identity>("GET", "/api/me")
      .then(signedIn)
      .catch((failure) => {
        if (failure instanceof ApiError && failure.status === 401) {
          signedOut();
        } else {
          setIdentity(cachedIdentity());
        }
      });
  }, []);

  if (identity === undefined) {
    return <p class="notice">Loading…</p>;
  }
  if (identity === null) {
    return <Login onSignedIn={signedIn} />;
  }
  if (identity.role === "display") {
    return <Display onSignedOut={signedOut} />;
  }
  if (identity.role === "admin" && location.search === WALL_SEARCH) {
    return <Display onSignedOut={signedOut} onClose={closeWall} />;
  }
  return <Station identity={{ ...identity, role: identity.role }} onSignedOut={signedOut} />;
}

function isNumberBox(target: EventTarget | null): target is HTMLInputElement {
  return target instanceof HTMLInputElement && target.type === "number";
}

// The browser takes scrolling over the number box in use as a press of the box's arrows, so a Family
// of 4 was saved as a Family of 1.
document.addEventListener(
  "wheel",
  ({ target }) => {
    if (!isNumberBox(target)) return;
    // Only while the browser handles this event: the page scrolls, and the box keeps the focus.
    target.readOnly = true;
    setTimeout(() => {
      target.readOnly = false;
    }, 0);
  },
  { passive: true },
);
// While Num Lock is off, the 2 and 8 of a number pad are arrows, and put a 1 in a blank box. The
// arrow keys themselves still change a number.
document.addEventListener("keydown", (event) => {
  const onNumberPad = event.location === KeyboardEvent.DOM_KEY_LOCATION_NUMPAD;
  if (onNumberPad && isNumberBox(event.target) && /^Arrow(Up|Down)$/.test(event.key)) {
    event.preventDefault();
  }
});
// The second click of a double click is meant for the button that the first one used. By then
// another may be in its place, such as the next card's Mark distributed.
document.addEventListener(
  "click",
  (event) => {
    if (event.detail > 1 && event.target instanceof Element && event.target.closest("button")) {
      event.preventDefault();
      event.stopPropagation();
    }
  },
  { capture: true },
);

render(<App />, document.getElementById("app") as HTMLElement);

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  void navigator.serviceWorker.register("/sw.js");
}
