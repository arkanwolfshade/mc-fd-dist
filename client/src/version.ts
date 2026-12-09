const REPOSITORY = "https://github.com/arkanwolfshade/mc-fd-dist";

// The commit this screen's code was built from. Only the container build sets it.
export const SCREEN_COMMIT = String(import.meta.env.VITE_APP_COMMIT ?? "");

// What /api/health says about the server. A copy that was never released says neither.
export interface ServerBuild {
  version?: string;
  commit?: string;
}

const short = (commit: string) => commit.slice(0, 7) || "development";

// The server and a screen left open across a deploy can be built from different commits.
export function aboutVersion(screenCommit: string, server: ServerBuild | null) {
  return {
    release: server ? (server.version ?? "development") : "unavailable offline",
    build: short(screenCommit),
    outdated: Boolean(screenCommit && server?.commit && server.commit !== screenCommit),
  };
}

export function wallVersion(screenCommit: string, server: ServerBuild | null): string {
  if (!server?.version) return "";
  const { release, build, outdated } = aboutVersion(screenCommit, server);
  return [release, build, ...(outdated ? ["reload to update"] : [])].join(" · ");
}

export function aboutLinks(version?: string): { label: string; href: string }[] {
  const releases = `${REPOSITORY}/releases`;
  return [
    { label: "Source code", href: REPOSITORY },
    { label: "Release notes", href: version ? `${releases}/tag/${version}` : releases },
    { label: "License", href: `${REPOSITORY}/blob/main/LICENSE` },
    { label: "Third-party notices", href: "/third-party-notices.txt" },
    { label: "Report a problem", href: `${REPOSITORY}/issues/new/choose` },
    { label: "Security policy", href: `${REPOSITORY}/blob/main/SECURITY.md` },
    { label: "Accessibility", href: `${REPOSITORY}/blob/main/ACCESSIBILITY.md` },
  ];
}
