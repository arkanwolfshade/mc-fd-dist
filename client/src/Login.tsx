import { useRef, useState } from "preact/hooks";
import { api, errorText } from "./api.js";
import { afterRender, ErrorMessage, focusHeading } from "./Controls.js";
import { Help } from "./Help.js";
import type { Identity } from "./types.js";

export function Login(props: { onSignedIn: (identity: Identity) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  // Help is shown from here, so that what was typed is still there on the way back.
  const [helping, setHelping] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  function showHelp(show: boolean) {
    setHelping(show);
    afterRender(() => focusHeading(heading.current));
  }

  async function submit(event: Event) {
    event.preventDefault();
    setError("");
    try {
      props.onSignedIn(await api<Identity>("POST", "/api/login", { username, password }));
    } catch (failure) {
      setError(errorText(failure, "Could not sign in"));
    }
  }

  if (helping) {
    return (
      <main>
        <h1 class="sr-only" ref={heading}>
          Help
        </h1>
        <Help>
          <div class="choices">
            <button type="button" onClick={() => showHelp(false)}>
              Back to sign in
            </button>
          </div>
        </Help>
      </main>
    );
  }

  return (
    <main>
      <form class="login panel" onSubmit={submit}>
        <h1 ref={heading}>Shift tracker</h1>
        <label>
          Username
          <input
            value={username}
            autocomplete="username"
            autocapitalize="off"
            required
            onInput={(e) => setUsername(e.currentTarget.value)}
          />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            autocomplete="current-password"
            required
            onInput={(e) => setPassword(e.currentTarget.value)}
          />
        </label>
        <ErrorMessage text={error} />
        <button class="primary" type="submit">
          Sign in
        </button>
        <button type="button" onClick={() => showHelp(true)}>
          Help
        </button>
      </form>
    </main>
  );
}
