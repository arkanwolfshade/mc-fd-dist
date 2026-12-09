import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { WorkingRole } from "../../server/accounts.js";
import admin from "../../docs/guides/en/admin.md?guide";
import distribution from "../../docs/guides/en/distribution.md?guide";
import frontDesk from "../../docs/guides/en/front-desk.md?guide";
import gettingStarted from "../../docs/guides/en/getting-started.md?guide";
import { About } from "./About.js";
import {
  SCHEMES,
  type Scheme,
  saveColorBlind,
  saveScheme,
  savedColorBlind,
  savedScheme,
} from "./scheme.js";

interface Guide {
  title: string;
  html: string;
}

const FRONT_DESK: Guide = { title: "Front desk guide", html: frontDesk };
const DISTRIBUTION: Guide = { title: "Distribution guide", html: distribution };
const ADMIN: Guide = { title: "Admin guide", html: admin };
const GETTING_STARTED: Guide = { title: "Getting started", html: gettingStarted };

// Each station starts on its own guide.
const GUIDES_BY_ROLE: Record<WorkingRole, [Guide, ...Guide[]]> = {
  front_desk: [FRONT_DESK, GETTING_STARTED],
  distribution: [DISTRIBUTION, GETTING_STARTED],
  admin: [ADMIN, FRONT_DESK, DISTRIBUTION, GETTING_STARTED],
};

const SCHEME_LABELS: Record<Scheme, string> = {
  auto: "Same as this device",
  light: "Light",
  dark: "Dark",
};

// With no role, no one is signed in, so only the guide for anyone is offered.
export function Help(props: { role?: WorkingRole; children?: ComponentChildren }) {
  const guides: [Guide, ...Guide[]] = props.role ? GUIDES_BY_ROLE[props.role] : [GETTING_STARTED];
  const [shown, setShown] = useState(guides[0]);
  const [scheme, setScheme] = useState(savedScheme);
  const [colorBlind, setColorBlind] = useState(savedColorBlind);

  return (
    <div class="help">
      {props.children}
      <nav class="choices" aria-label="Guides">
        {guides.map((guide) => (
          <button
            key={guide.title}
            class={guide === shown ? "selected" : ""}
            aria-pressed={guide === shown}
            onClick={() => setShown(guide)}
          >
            {guide.title}
          </button>
        ))}
      </nav>
      <fieldset>
        <legend>Colors on this device</legend>
        <div class="choices">
          {SCHEMES.map((option) => (
            <button
              key={option}
              class={option === scheme ? "selected" : ""}
              aria-pressed={option === scheme}
              onClick={() => {
                saveScheme(option);
                setScheme(option);
              }}
            >
              {SCHEME_LABELS[option]}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Color-blind friendly colors</legend>
        <div class="choices">
          {[false, true].map((on) => (
            <button
              key={String(on)}
              class={on === colorBlind ? "selected" : ""}
              aria-pressed={on === colorBlind}
              onClick={() => {
                saveColorBlind(on);
                setColorBlind(on);
              }}
            >
              {on ? "On" : "Off"}
            </button>
          ))}
        </div>
      </fieldset>
      {/* Written in this repository and converted at build time, never user input. */}
      {/* oxlint-disable-next-line react/no-danger */}
      {/* nosemgrep: javascript_react_rule-dangerouslysetinnerhtml, react-dangerouslysetinnerhtml -- the HTML is converted from this repository's guides at build time */}
      <article class="guide panel" dangerouslySetInnerHTML={{ __html: shown.html }} />
      <About />
    </div>
  );
}
