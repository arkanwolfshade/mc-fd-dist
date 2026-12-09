import { useEffect, useState } from "preact/hooks";
import { aboutLinks, aboutVersion, SCREEN_COMMIT, type ServerBuild } from "./version.js";
import { api } from "./api.js";

export const loadServerBuild = () => api<ServerBuild>("GET", "/api/health").catch(() => null);

export function About() {
  const [server, setServer] = useState<ServerBuild | null | undefined>(undefined);
  useEffect(() => {
    void loadServerBuild().then(setServer);
  }, []);
  const { release, build, outdated } = aboutVersion(SCREEN_COMMIT, server ?? null);

  return (
    <section class="about panel" aria-labelledby="about-heading">
      <h2 id="about-heading">About</h2>
      <p>Release: {server === undefined ? "…" : release}</p>
      <p>This screen's build: {build}</p>
      {outdated && <p class="warning">This screen is older than the server. Reload to update.</p>}
      <ul>
        {aboutLinks(server?.version).map((link) => (
          <li key={link.label}>
            <a href={link.href} target="_blank" rel="noopener noreferrer">
              {link.label}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
