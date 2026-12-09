import { describe, expect, it } from "vitest";
import { aboutLinks, aboutVersion, wallVersion } from "./version.js";

const SCREEN = "2f98dca0000000000000000000000000000000aa";
const NEWER = "8c13d190000000000000000000000000000000bb";

describe("the version About shows", () => {
  it("names the server's release and the screen's own build", () => {
    expect(aboutVersion(SCREEN, { version: "v0.13.0", commit: SCREEN })).toEqual({
      release: "v0.13.0",
      build: "2f98dca",
      outdated: false,
    });
  });

  it("says the screen is out of date when the server was built from another commit", () => {
    expect(aboutVersion(SCREEN, { version: "v0.14.0", commit: NEWER }).outdated).toBe(true);
  });

  it("calls a copy that was never released a development one", () => {
    expect(aboutVersion("", {})).toEqual({
      release: "development",
      build: "development",
      outdated: false,
    });
  });

  it("keeps the build when the server cannot be reached", () => {
    expect(aboutVersion(SCREEN, null)).toEqual({
      release: "unavailable offline",
      build: "2f98dca",
      outdated: false,
    });
  });
});

describe("the wall display's corner", () => {
  it("shows the release and the build", () => {
    expect(wallVersion(SCREEN, { version: "v0.13.0", commit: SCREEN })).toBe("v0.13.0 · 2f98dca");
  });

  it("asks for a reload when the screen is out of date", () => {
    expect(wallVersion(SCREEN, { version: "v0.14.0", commit: NEWER })).toBe(
      "v0.14.0 · 2f98dca · reload to update",
    );
  });

  it("shows nothing on a copy that was never released", () => {
    expect(wallVersion("", {})).toBe("");
  });
});

describe("About's links", () => {
  const href = (label: string, version?: string) =>
    aboutLinks(version).find((link) => link.label === label)?.href;

  it("opens the notes of the release that is running", () => {
    expect(href("Release notes", "v0.13.0")).toBe(
      "https://github.com/arkanwolfshade/mc-fd-dist/releases/tag/v0.13.0",
    );
  });

  it("opens the list of releases when no release is named", () => {
    expect(href("Release notes")).toBe("https://github.com/arkanwolfshade/mc-fd-dist/releases");
  });

  it("sends a problem to the issue forms, which warn that issues are public", () => {
    expect(href("Report a problem")).toBe(
      "https://github.com/arkanwolfshade/mc-fd-dist/issues/new/choose",
    );
  });
});
